// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/dashi_print.h"

#include <algorithm>
#include <cmath>
#include <string_view>
#include <utility>
#include <variant>
#include <vector>

#include "base/base64.h"
#include "base/compiler_specific.h"
#include "base/containers/span.h"
#include "base/files/file_util.h"
#include "base/functional/bind.h"
#include "base/memory/read_only_shared_memory_region.h"
#include "base/numerics/byte_conversions.h"
#include "base/strings/string_view_util.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/sequenced_task_runner.h"
#include "base/task/thread_pool.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/dashi/dashi_bridge.h"
#include "chrome/browser/printing/print_view_manager.h"
#include "chrome/browser/printing/printing_service.h"
#include "chrome/services/printing/public/mojom/printing_service.mojom.h"
#include "components/printing/browser/print_to_pdf/pdf_print_utils.h"
#include "content/public/browser/web_contents.h"
#include "mojo/public/cpp/bindings/callback_helpers.h"
#include "printing/mojom/print.mojom.h"
#include "printing/pdf_render_settings.h"
#include "printing/print_job_constants.h"
#include "printing/printing_utils.h"
#include "printing/pwg_raster_settings.h"
#include "third_party/skia/include/core/SkBitmap.h"
#include "third_party/skia/include/core/SkColor.h"
#include "ui/gfx/codec/png_codec.h"
#include "ui/gfx/geometry/rect.h"

namespace dashi {
namespace {

using printing::PrinterSemanticCapsAndDefaults;
using printing::mojom::ColorModel;
using printing::mojom::DuplexMode;

constexpr double kMicronsPerInch = 25400.0;
// The margins of a page laid out for paper unless asked otherwise: DevTools'
// Page.printToPDF's, about 1 cm.
constexpr double kDefaultMarginInches = 0.4;
// The most pages a preview sends as images; `pageCount` says how many there
// are.
constexpr size_t kMaxPreviewPages = 200;

constexpr base::TaskTraits kBlocking = {
    base::MayBlock(), base::TaskPriority::USER_VISIBLE,
    base::TaskShutdownBehavior::SKIP_ON_SHUTDOWN};

std::string DuplexName(DuplexMode mode) {
  switch (mode) {
    case DuplexMode::kSimplex:
      return "simplex";
    case DuplexMode::kLongEdge:
      return "long";
    case DuplexMode::kShortEdge:
      return "short";
    default:
      return std::string();
  }
}

DuplexMode DuplexOf(const std::string& name) {
  return name == "long"    ? DuplexMode::kLongEdge
         : name == "short" ? DuplexMode::kShortEdge
                           : DuplexMode::kSimplex;
}

base::DictValue SizeOf(const gfx::Size& size) {
  return base::DictValue().Set("x", size.width()).Set("y", size.height());
}

// The printers CUPS (or the platform's backend) knows, and its default.
base::DictValue ListPrinters(const std::string& locale) {
  scoped_refptr<printing::PrintBackend> backend =
      printing::PrintBackend::CreateInstance(locale);
  printing::PrinterList printers;
  base::DictValue message = base::DictValue().Set("type", "printers");
  base::ListValue list;
  // CUPS fails with no printers set up, as when it isn't there: either way,
  // none (as Chrome's print preview lists them).
  if (backend->EnumeratePrinters(printers) !=
      printing::mojom::ResultCode::kSuccess) {
    message.Set("printers", std::move(list));
    message.Set("default", std::string());
    return message;
  }
  std::string default_name;
  backend->GetDefaultPrinterName(default_name);
  for (const printing::PrinterBasicInfo& printer : printers) {
    list.Append(base::DictValue()
                    .Set("name", printer.printer_name)
                    .Set("displayName", printer.display_name.empty()
                                            ? printer.printer_name
                                            : printer.display_name)
                    .Set("description", printer.printer_description)
                    .Set("default", printer.printer_name == default_name));
  }
  message.Set("printers", std::move(list));
  message.Set("default", default_name);
  return message;
}

std::optional<PrinterSemanticCapsAndDefaults> CapsOf(
    const std::string& locale,
    const std::string& printer) {
  scoped_refptr<printing::PrintBackend> backend =
      printing::PrintBackend::CreateInstance(locale);
  PrinterSemanticCapsAndDefaults caps;
  if (backend->GetPrinterSemanticCapsAndDefaults(printer, &caps) !=
      printing::mojom::ResultCode::kSuccess) {
    return std::nullopt;
  }
  return caps;
}

// "Save as PDF": the common papers, the locale's first, in color or not.
PrinterSemanticCapsAndDefaults PdfCaps(const std::string& locale) {
  PrinterSemanticCapsAndDefaults caps;
  caps.color_changeable = true;
  caps.color_default = true;
  caps.copies_max = 1;
  caps.duplex_modes = {DuplexMode::kSimplex};
  caps.duplex_default = DuplexMode::kSimplex;
  using Paper = PrinterSemanticCapsAndDefaults::Paper;
  caps.papers = {
      Paper("A4", "iso_a4_210x297mm", gfx::Size(210000, 297000)),
      Paper("Letter", "na_letter_8.5x11in", gfx::Size(215900, 279400)),
      Paper("Legal", "na_legal_8.5x14in", gfx::Size(215900, 355600)),
      Paper("A3", "iso_a3_297x420mm", gfx::Size(297000, 420000)),
      Paper("A5", "iso_a5_148x210mm", gfx::Size(148000, 210000)),
      Paper("Tabloid", "na_ledger_11x17in", gfx::Size(279400, 431800)),
  };
  const gfx::Size local =
      printing::GetDefaultPaperSizeFromLocaleMicrons(locale);
  caps.default_paper = caps.papers[0];
  for (const Paper& paper : caps.papers) {
    if (paper.size_um() == local) {
      caps.default_paper = paper;
    }
  }
  caps.dpis = {gfx::Size(300, 300)};
  caps.default_dpi = gfx::Size(300, 300);
  return caps;
}

base::DictValue OptionsOf(const PrinterSemanticCapsAndDefaults& caps) {
  base::ListValue duplex;
  for (DuplexMode mode : caps.duplex_modes) {
    if (std::string name = DuplexName(mode); !name.empty()) {
      duplex.Append(name);
    }
  }
  base::ListValue papers;
  for (const PrinterSemanticCapsAndDefaults::Paper& paper : caps.papers) {
    const gfx::Rect& area = paper.printable_area_um();
    papers.Append(base::DictValue()
                      .Set("name", paper.display_name())
                      .Set("vendor", paper.vendor_id())
                      .Set("width", paper.size_um().width())
                      .Set("height", paper.size_um().height())
                      .Set("printable", base::DictValue()
                                            .Set("left", area.x())
                                            .Set("top", area.y())
                                            .Set("width", area.width())
                                            .Set("height", area.height())));
  }
  base::ListValue dpis;
  for (const gfx::Size& dpi : caps.dpis) {
    dpis.Append(SizeOf(dpi));
  }
  return base::DictValue()
      .Set("copiesMax", caps.copies_max)
      .Set("collate", base::DictValue()
                          .Set("capable", caps.collate_capable)
                          .Set("default", caps.collate_default))
      .Set("color", base::DictValue()
                        .Set("changeable", caps.color_changeable)
                        .Set("default", caps.color_default))
      .Set("duplex", base::DictValue()
                         .Set("modes", std::move(duplex))
                         .Set("default", DuplexName(caps.duplex_default)))
      .Set("papers", std::move(papers))
      .Set("paper", caps.default_paper.vendor_id())
      .Set("dpis", std::move(dpis))
      .Set("dpi", SizeOf(caps.default_dpi));
}

// PWG raster (as components/pwg_encoder writes it: "RaS2", then a 1796-byte
// header and run-length rows a page) to PNG data URLs. The raster comes
// from the sandboxed printing service, so every read is checked.
base::ListValue DecodePages(base::ReadOnlySharedMemoryRegion region) {
  constexpr size_t kHeaderSize = 1796;
  constexpr size_t kWidthAt = 372;
  constexpr size_t kHeightAt = 376;
  constexpr size_t kBitsPerPixelAt = 388;
  base::ListValue pages;
  base::ReadOnlySharedMemoryMapping mapping = region.Map();
  if (!mapping.IsValid()) {
    return pages;
  }
  base::span<const uint8_t> data = mapping.GetMemoryAsSpan<uint8_t>();
  if (data.size() < 4 || base::as_string_view(data.first(4u)) != "RaS2") {
    return pages;
  }
  size_t at = 4;
  while (data.size() - at >= kHeaderSize && pages.size() < kMaxPreviewPages) {
    base::span<const uint8_t> header = data.subspan(at, kHeaderSize);
    auto field = [&](size_t offset) {
      return base::U32FromBigEndian(header.subspan(offset).first<4u>());
    };
    const uint32_t width = field(kWidthAt);
    const uint32_t height = field(kHeightAt);
    const uint32_t bits = field(kBitsPerPixelAt);
    at += kHeaderSize;
    if (width == 0 || height == 0 || width > 4096 || height > 8192 ||
        (bits != 8 && bits != 24)) {
      break;
    }
    const size_t pixel_bytes = bits / 8;
    SkBitmap bitmap;
    if (!bitmap.tryAllocN32Pixels(width, height, /*isOpaque=*/true)) {
      break;
    }
    std::vector<uint32_t> row(width);
    bool ok = true;
    for (uint32_t y = 0; ok && y < height;) {
      if (at >= data.size()) {
        ok = false;
        break;
      }
      const uint32_t repeat = data[at++] + 1u;
      for (uint32_t x = 0; x < width;) {
        if (at >= data.size()) {
          ok = false;
          break;
        }
        // N same pixels: N - 1, then the pixel; N different ones: 1 - N,
        // then each.
        const int code = static_cast<int8_t>(data[at++]);
        const bool same = code >= 0;
        const uint32_t count = static_cast<uint32_t>(same ? code + 1 : 1 - code);
        const size_t bytes = (same ? 1 : count) * pixel_bytes;
        if (count > width - x || data.size() - at < bytes) {
          ok = false;
          break;
        }
        base::span<const uint8_t> pixels = data.subspan(at, bytes);
        for (uint32_t i = 0; i < count; ++i) {
          base::span<const uint8_t> pixel =
              pixels.subspan((same ? 0 : i) * pixel_bytes, pixel_bytes);
          const uint8_t r = pixel[0];
          const uint8_t g = pixel_bytes == 3 ? pixel[1] : r;
          const uint8_t b = pixel_bytes == 3 ? pixel[2] : r;
          row[x++] = SkPreMultiplyARGB(0xFF, r, g, b);
        }
        at += bytes;
      }
      for (uint32_t i = 0; ok && i < repeat && y < height; ++i, ++y) {
        // SAFETY: the bitmap is `width` pixels wide, as `row` is.
        std::ranges::copy(row, UNSAFE_BUFFERS(base::span(bitmap.getAddr32(0, y),
                                                         width))
                                   .begin());
      }
    }
    if (!ok) {
      break;
    }
    std::optional<std::vector<uint8_t>> png =
        gfx::PNGCodec::EncodeBGRASkBitmap(bitmap,
                                          /*discard_transparency=*/true);
    if (!png) {
      break;
    }
    pages.Append("data:image/png;base64," + base::Base64Encode(*png));
  }
  return pages;
}

}  // namespace

Printing::Preview::Preview() = default;
Printing::Preview::Preview(const Preview&) = default;
Printing::Preview::~Preview() = default;

Printing::Queued::Queued(const bridge::Command& command,
                         base::WeakPtr<content::WebContents> contents)
    : command(command), contents(std::move(contents)) {}
Printing::Queued::Queued(Queued&&) = default;
Printing::Queued& Printing::Queued::operator=(Queued&&) = default;
Printing::Queued::~Queued() = default;

Printing::Printing(DashiBridge* bridge) : bridge_(bridge) {}

Printing::~Printing() = default;

void Printing::Send(base::DictValue message) {
  bridge_->WriteMessage(std::move(message));
}

void Printing::Handle(const bridge::Command& command) {
  const std::string locale = g_browser_process->GetApplicationLocale();
  if (command.kind == bridge::CommandKind::kPrinters) {
    base::ThreadPool::PostTaskAndReplyWithResult(
        FROM_HERE, kBlocking, base::BindOnce(&ListPrinters, locale),
        base::BindOnce(&Printing::Send, weak_factory_.GetWeakPtr()));
    return;
  }
  if (command.kind != bridge::CommandKind::kPrinterOptions) {
    return;
  }
  const std::string printer = command.print.printer;
  auto reply = [](base::WeakPtr<Printing> self, std::string printer,
                  std::optional<PrinterSemanticCapsAndDefaults> caps) {
    if (!self) {
      return;
    }
    base::DictValue message = base::DictValue()
                                  .Set("type", "printerOptions")
                                  .Set("printer", printer);
    if (caps) {
      message.Set("options", OptionsOf(*caps));
    } else {
      message.Set("error", "unavailable");
    }
    self->Send(std::move(message));
  };
  if (printer == "pdf") {
    reply(weak_factory_.GetWeakPtr(), printer, PdfCaps(locale));
    return;
  }
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, kBlocking, base::BindOnce(&CapsOf, locale, printer),
      base::BindOnce(reply, weak_factory_.GetWeakPtr(), printer));
}

void Printing::HandleTab(const bridge::Command& command,
                         content::WebContents* contents) {
  const int32_t tab = *command.tab;
  const bridge::PrintOptions& options = command.print;
  auto* manager = printing::PrintViewManager::FromWebContents(contents);
  if (command.kind == bridge::CommandKind::kPrintPreview) {
    if (!manager) {
      SendPreviewError(tab, command.request, "unavailable");
      return;
    }
    const double margin =
        options.margins == "none" ? 0 : kDefaultMarginInches;
    auto inches = [&](int microns) {
      return options.margins == "custom" ? microns / kMicronsPerInch : margin;
    };
    // As DevTools' Page.printToPDF: the paper portrait, and the page turned
    // on it.
    auto params = print_to_pdf::GetPrintPagesParams(
        contents->GetLastCommittedURL(), options.landscape,
        options.header_footer, options.backgrounds, options.scale / 100.0,
        options.paper_width / kMicronsPerInch,
        options.paper_height / kMicronsPerInch, inches(options.margin_top),
        inches(options.margin_bottom), inches(options.margin_left),
        inches(options.margin_right), /*header_template=*/std::nullopt,
        /*footer_template=*/std::nullopt, /*prefer_css_page_size=*/false,
        /*generate_tagged_pdf=*/std::nullopt,
        /*generate_document_outline=*/std::nullopt);
    if (auto* error = std::get_if<std::string>(&params)) {
      SendPreviewError(tab, command.request, *error);
      return;
    }
    pending_tab_ = tab;
    pending_request_ = command.request;
    if (laying_out_) {
      queued_.emplace(command, contents->GetWeakPtr());
      return;
    }
    Preview preview;
    preview.tab = tab;
    preview.request = command.request;
    preview.options = options;
    preview.title = base::UTF16ToUTF8(contents->GetTitle());
    preview.url = contents->GetLastCommittedURL().spec();
    laying_out_ = true;
    manager->PrintToPdf(
        contents->GetPrimaryMainFrame(), options.pages,
        std::move(std::get<printing::mojom::PrintPagesParamsPtr>(params)),
        base::BindOnce(&Printing::OnPdf, weak_factory_.GetWeakPtr(),
                       std::move(preview)));
    return;
  }
  if (command.kind != bridge::CommandKind::kPrint) {
    return;
  }
  if (!preview_ || preview_->tab != tab) {
    SendPrinted(tab, command.request, options.printer, "noPreview");
    return;
  }
  if (options.printer == "pdf") {
    base::ThreadPool::PostTaskAndReplyWithResult(
        FROM_HERE, kBlocking,
        base::BindOnce(
            [](base::FilePath path, scoped_refptr<base::RefCountedMemory> pdf) {
              return base::WriteFile(path, base::span(*pdf));
            },
            options.path, preview_->pdf),
        base::BindOnce(
            [](base::WeakPtr<Printing> self, int32_t tab, int32_t request,
               bool written) {
              if (self) {
                self->SendPrinted(tab, request, "pdf",
                                  written ? std::string() : "writeFailed");
              }
            },
            weak_factory_.GetWeakPtr(), tab, command.request));
    return;
  }
  if (!manager) {
    SendPrinted(tab, command.request, options.printer, "unavailable");
    return;
  }
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, kBlocking,
      base::BindOnce(&CapsOf, g_browser_process->GetApplicationLocale(),
                     options.printer),
      base::BindOnce(&Printing::PrintTo, weak_factory_.GetWeakPtr(),
                     contents->GetWeakPtr(), command.request, options));
}

void Printing::OnPdf(Preview preview,
                     print_to_pdf::PdfPrintResult result,
                     scoped_refptr<base::RefCountedMemory> pdf) {
  // The one waiting starts once Chrome has let go of this one.
  if (queued_) {
    base::SequencedTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE,
        base::BindOnce(&Printing::RunQueued, weak_factory_.GetWeakPtr()));
  } else {
    laying_out_ = false;
  }
  if (preview.tab != pending_tab_ || preview.request != pending_request_) {
    return;  // a newer preview was asked for
  }
  if (result != print_to_pdf::PdfPrintResult::kPrintSuccess || !pdf ||
      pdf->size() == 0) {
    SendPreviewError(preview.tab, preview.request,
                     print_to_pdf::PdfPrintResultToString(result));
    return;
  }
  base::MappedReadOnlyRegion memory =
      base::ReadOnlySharedMemoryRegion::Create(pdf->size());
  if (!memory.IsValid()) {
    SendPreviewError(preview.tab, preview.request, "outOfMemory");
    return;
  }
  memory.mapping.GetMemoryAsSpan<uint8_t>().copy_from(base::span(*pdf));
  preview.pdf = std::move(pdf);
  if (!converter_) {
    GetPrintingService()->BindPdfToPwgRasterConverter(
        converter_.BindNewPipeAndPassReceiver());
    converter_.reset_on_disconnect();
  }
  // The page's width in pixels, at a whole number of dots an inch.
  const bridge::PrintOptions& options = preview.options;
  const int across =
      options.landscape ? options.paper_height : options.paper_width;
  const int down =
      options.landscape ? options.paper_width : options.paper_height;
  const int dpi = std::max(
      1, static_cast<int>(std::lround(options.preview_width *
                                      kMicronsPerInch / across)));
  const gfx::Size pixels(
      std::max(1, static_cast<int>(std::lround(across * dpi / kMicronsPerInch))),
      std::max(1, static_cast<int>(std::lround(down * dpi / kMicronsPerInch))));
  printing::PdfRenderSettings settings(
      gfx::Rect(pixels), gfx::Point(), gfx::Size(dpi, dpi),
      /*autorotate=*/true, options.color,
      printing::PdfRenderSettings::Mode::NORMAL);
  printing::PwgRasterSettings raster;
  raster.duplex_mode = DuplexMode::kSimplex;
  raster.odd_page_transform = printing::TRANSFORM_NORMAL;
  raster.rotate_all_pages = false;
  raster.reverse_page_order = false;
  raster.use_color = options.color;
  converter_->Convert(
      std::move(memory.region), settings, raster,
      mojo::WrapCallbackWithDefaultInvokeIfNotRun(
          base::BindOnce(&Printing::OnRaster, weak_factory_.GetWeakPtr(),
                         std::move(preview)),
          base::ReadOnlySharedMemoryRegion(), 0u));
}

void Printing::RunQueued() {
  laying_out_ = false;
  if (!queued_) {
    return;
  }
  Queued next = std::move(*queued_);
  queued_.reset();
  if (next.contents) {
    HandleTab(next.command, next.contents.get());
  }
}

void Printing::OnRaster(Preview preview,
                        base::ReadOnlySharedMemoryRegion raster,
                        uint32_t page_count) {
  if (preview.tab != pending_tab_ || preview.request != pending_request_) {
    return;
  }
  if (!raster.IsValid() || page_count == 0) {
    SendPreviewError(preview.tab, preview.request, "rasterFailed");
    return;
  }
  preview.page_count = page_count;
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, kBlocking, base::BindOnce(&DecodePages, std::move(raster)),
      base::BindOnce(&Printing::OnPages, weak_factory_.GetWeakPtr(),
                     std::move(preview)));
}

void Printing::OnPages(Preview preview, base::ListValue pages) {
  if (preview.tab != pending_tab_ || preview.request != pending_request_) {
    return;
  }
  pending_tab_ = 0;
  pending_request_ = 0;
  if (pages.empty()) {
    SendPreviewError(preview.tab, preview.request, "rasterFailed");
    return;
  }
  const int32_t tab = preview.tab;
  const int32_t request = preview.request;
  const uint32_t page_count = preview.page_count;
  preview_ = std::move(preview);
  Send(base::DictValue()
           .Set("type", "printPreview")
           .Set("tab", tab)
           .Set("request", request)
           .Set("pageCount", static_cast<int>(page_count))
           .Set("pages", std::move(pages)));
}

void Printing::SendPreviewError(int32_t tab,
                                int32_t request,
                                std::string error) {
  if (tab == pending_tab_ && request == pending_request_) {
    pending_tab_ = 0;
    pending_request_ = 0;
  }
  Send(base::DictValue()
           .Set("type", "printPreview")
           .Set("tab", tab)
           .Set("request", request)
           .Set("error", std::move(error)));
}

void Printing::PrintTo(
    base::WeakPtr<content::WebContents> contents,
    int32_t request,
    bridge::PrintOptions options,
    std::optional<PrinterSemanticCapsAndDefaults> caps) {
  if (!contents) {
    return;
  }
  const int32_t tab = DashiBridge::TabId(contents.get());
  auto* manager = printing::PrintViewManager::FromWebContents(contents.get());
  if (!preview_ || preview_->tab != tab || !manager) {
    SendPrinted(tab, request, options.printer, "noPreview");
    return;
  }
  if (!caps) {
    SendPrinted(tab, request, options.printer, "unavailable");
    return;
  }
  // Only what the printer takes; its own default for the rest.
  const bool color = caps->color_changeable ? options.color
                                            : caps->color_default;
  ColorModel model = color ? caps->color_model : caps->bw_model;
  if (model == ColorModel::kUnknownColorModel) {
    model = color ? ColorModel::kColor : ColorModel::kGray;
  }
  DuplexMode duplex = DuplexOf(options.duplex);
  if (!std::ranges::contains(caps->duplex_modes, duplex)) {
    duplex = DuplexMode::kSimplex;
  }
  gfx::Size dpi = caps->default_dpi.IsEmpty() ? gfx::Size(300, 300)
                                              : caps->default_dpi;
  for (const gfx::Size& offered : caps->dpis) {
    if (options.dpi && offered.width() == options.dpi) {
      dpi = offered;
    }
  }
  // The paper asked for, else the one the preview was laid out on, else the
  // printer's default.
  const bridge::PrintOptions& laid_out = preview_->options;
  const gfx::Size sheet(laid_out.paper_width, laid_out.paper_height);
  PrinterSemanticCapsAndDefaults::Paper paper = caps->default_paper;
  bool chosen = false;
  for (const PrinterSemanticCapsAndDefaults::Paper& offered : caps->papers) {
    if (!options.paper_vendor.empty() &&
        offered.vendor_id() == options.paper_vendor) {
      paper = offered;
      chosen = true;
    }
  }
  for (const PrinterSemanticCapsAndDefaults::Paper& offered : caps->papers) {
    if (!chosen && std::abs(offered.size_um().width() - sheet.width()) < 1000 &&
        std::abs(offered.size_um().height() - sheet.height()) < 1000) {
      paper = offered;
      chosen = true;
    }
  }
  const gfx::Size paper_size =
      paper.size_um().IsEmpty() ? sheet : paper.size_um();
  // As print preview's ticket: the PDF already holds the layout (margins,
  // scale, headers, backgrounds and the pages chosen).
  base::DictValue settings =
      base::DictValue()
          .Set(printing::kSettingHeaderFooterEnabled, false)
          .Set(printing::kSettingShouldPrintBackgrounds, false)
          .Set(printing::kSettingShouldPrintSelectionOnly, false)
          .Set(printing::kSettingCollate,
               caps->collate_capable ? options.collate : caps->collate_default)
          .Set(printing::kSettingCopies,
               std::clamp(options.copies, 1, std::max(1, caps->copies_max)))
          .Set(printing::kSettingColor, static_cast<int>(model))
          .Set(printing::kSettingDuplexMode, static_cast<int>(duplex))
          .Set(printing::kSettingLandscape, laid_out.landscape)
          .Set(printing::kSettingDeviceName, options.printer)
          .Set(printing::kSettingScaleFactor, 100)
          .Set(printing::kSettingRasterizePdf, false)
          .Set(printing::kSettingPagesPerSheet, 1)
          .Set(printing::kSettingDpiHorizontal, dpi.width())
          .Set(printing::kSettingDpiVertical, dpi.height())
          .Set(printing::kSettingMarginsType,
               static_cast<int>(printing::mojom::MarginType::kNoMargins))
          .Set(printing::kSettingMediaSize,
               base::DictValue()
                   .Set(printing::kSettingMediaSizeWidthMicrons,
                        paper_size.width())
                   .Set(printing::kSettingMediaSizeHeightMicrons,
                        paper_size.height())
                   .Set(printing::kSettingMediaSizeVendorId, paper.vendor_id()))
          .Set(printing::kSettingPreviewModifiable, true)
          .Set(printing::kSettingPrinterType,
               static_cast<int>(printing::mojom::PrinterType::kLocal))
          .Set(printing::kSettingPreviewPageCount,
               static_cast<int>(preview_->page_count))
          .Set(printing::kSettingPageRange, base::ListValue());
  manager->PrintForPrintPreview(
      std::move(settings), preview_->pdf, contents->GetPrimaryMainFrame(),
      base::BindOnce(&Printing::OnPrinted, weak_factory_.GetWeakPtr(), tab,
                     request, options.printer));
}

void Printing::OnPrinted(int32_t tab,
                         int32_t request,
                         std::string printer,
                         const base::Value& error) {
  // None: sent to the printer; a string: why not; null without one: the
  // platform cancelled it.
  SendPrinted(tab, request, printer,
              error.is_string() ? error.GetString() : std::string());
}

void Printing::SendPrinted(int32_t tab,
                           int32_t request,
                           const std::string& printer,
                           std::string error) {
  base::DictValue message = base::DictValue()
                                .Set("type", "printed")
                                .Set("tab", tab)
                                .Set("request", request)
                                .Set("printer", printer);
  if (!error.empty()) {
    message.Set("error", std::move(error));
  }
  Send(std::move(message));
}

}  // namespace dashi
