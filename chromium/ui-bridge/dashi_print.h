// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_PRINT_H_
#define CHROME_BROWSER_DASHI_DASHI_PRINT_H_

#include <cstdint>
#include <optional>

#include "base/memory/raw_ptr.h"
#include "base/memory/ref_counted_memory.h"
#include "base/memory/weak_ptr.h"
#include "base/values.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/services/printing/public/mojom/pdf_to_pwg_raster_converter.mojom.h"
#include "components/printing/browser/print_to_pdf/pdf_print_result.h"
#include "mojo/public/cpp/bindings/remote.h"
#include "printing/backend/print_backend.h"

namespace content {
class WebContents;
}

namespace dashi {

class DashiBridge;

// Printing for the shell's print sheet, the engine half (docs/bridge.md,
// "Printing"): the printers there are and what each can do, a tab laid out
// for paper as a PDF (as DevTools' Page.printToPDF does) with its pages as
// images, rasterized in Chrome's sandboxed printing service, and that PDF
// printed or saved. Lives with the bridge, on the UI thread.
class Printing {
 public:
  explicit Printing(DashiBridge* bridge);
  Printing(const Printing&) = delete;
  Printing& operator=(const Printing&) = delete;
  ~Printing();

  // kPrinters or kPrinterOptions.
  void Handle(const bridge::Command& command);
  // kPrintPreview or kPrint, for `contents`, the command's tab.
  void HandleTab(const bridge::Command& command,
                 content::WebContents* contents);

 private:
  // The last preview laid out: what kPrint prints.
  struct Preview {
    Preview();
    Preview(const Preview&);
    ~Preview();
    int32_t tab = 0;
    int32_t request = 0;
    bridge::PrintOptions options;
    std::string title;
    std::string url;
    scoped_refptr<base::RefCountedMemory> pdf;
    uint32_t page_count = 0;
  };

  void OnPdf(Preview preview,
             print_to_pdf::PdfPrintResult result,
             scoped_refptr<base::RefCountedMemory> pdf);
  void RunQueued();
  void OnRaster(Preview preview,
                base::ReadOnlySharedMemoryRegion raster,
                uint32_t page_count);
  void OnPages(Preview preview, base::ListValue pages);
  void SendPreviewError(int32_t tab, int32_t request, std::string error);
  // kPrint to a printer, once its capabilities are known.
  void PrintTo(base::WeakPtr<content::WebContents> contents,
               int32_t request,
               bridge::PrintOptions options,
               std::optional<printing::PrinterSemanticCapsAndDefaults> caps);
  void OnPrinted(int32_t tab,
                 int32_t request,
                 std::string printer,
                 const base::Value& error);
  void Send(base::DictValue message);
  void SendPrinted(int32_t tab,
                   int32_t request,
                   const std::string& printer,
                   std::string error);

  raw_ptr<DashiBridge> bridge_;
  std::optional<Preview> preview_;
  // The newest preview asked for: older ones still on their way are dropped.
  int32_t pending_tab_ = 0;
  int32_t pending_request_ = 0;
  // Chrome lays out one page at a time: a preview asked for meanwhile waits
  // here, the newest only.
  bool laying_out_ = false;
  struct Queued {
    Queued(const bridge::Command& command,
           base::WeakPtr<content::WebContents> contents);
    Queued(Queued&&);
    Queued& operator=(Queued&&);
    ~Queued();
    bridge::Command command;
    base::WeakPtr<content::WebContents> contents;
  };
  std::optional<Queued> queued_;
  mojo::Remote<printing::mojom::PdfToPwgRasterConverter> converter_;
  base::WeakPtrFactory<Printing> weak_factory_{this};
};

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_PRINT_H_
