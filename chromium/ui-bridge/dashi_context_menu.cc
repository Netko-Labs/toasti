// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/dashi_context_menu.h"

#include <optional>
#include <string>
#include <utility>

#include "base/containers/fixed_flat_map.h"
#include "base/containers/fixed_flat_set.h"
#include "base/functional/bind.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/strcat.h"
#include "base/strings/utf_string_conversions.h"
#include "chrome/app/chrome_command_ids.h"
#include "chrome/browser/ui/tab_contents/chrome_web_contents_menu_helper.h"
#include "content/public/browser/browser_context.h"
#include "content/public/browser/context_menu_params.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "ui/base/accelerators/accelerator.h"
#include "ui/base/clipboard/clipboard.h"
#include "ui/base/clipboard/clipboard_format_type.h"
#include "ui/base/data_transfer_policy/data_transfer_endpoint.h"
#include "ui/menus/simple_menu_model.h"
#include "ui/events/event_constants.h"
#include "ui/events/keycodes/keyboard_codes.h"
#include "ui/gfx/text_elider.h"
#include "ui/gfx/text_utils.h"

namespace dashi {

namespace {

// Chrome's commands the shell words itself, by today's ids (the shell's
// `state/menus.ts`). `searchSelection` the shell runs with Toasti's engine.
constexpr auto kIds = base::MakeFixedFlatMap<int, std::string_view>({
    {IDC_CONTENT_CONTEXT_OPENLINKNEWTAB, "openLinkInNewTab"},
    {IDC_CONTENT_CONTEXT_COPYLINKLOCATION, "copyLink"},
    {IDC_CONTENT_CONTEXT_SAVELINKAS, "saveLinkAs"},
    {IDC_CONTENT_CONTEXT_OPENIMAGENEWTAB, "openImageInNewTab"},
    {IDC_CONTENT_CONTEXT_SAVEIMAGEAS, "saveImage"},
    {IDC_CONTENT_CONTEXT_COPYIMAGE, "copyImage"},
    {IDC_CONTENT_CONTEXT_COPYIMAGELOCATION, "copyImageAddress"},
    {IDC_CONTENT_CONTEXT_UNDO, "undo"},
    {IDC_CONTENT_CONTEXT_REDO, "redo"},
    {IDC_CONTENT_CONTEXT_CUT, "cut"},
    {IDC_CONTENT_CONTEXT_COPY, "copy"},
    {IDC_CONTENT_CONTEXT_PASTE, "paste"},
    {IDC_CONTENT_CONTEXT_PASTE_AND_MATCH_STYLE, "pasteAsPlainText"},
    {IDC_CONTENT_CONTEXT_SELECTALL, "selectAll"},
    {IDC_CONTENT_CONTEXT_SEARCHWEBFOR, "searchSelection"},
    {IDC_CONTENT_CONTEXT_SEARCHWEBFORNEWTAB, "searchSelection"},
    {IDC_BACK, "back"},
    {IDC_FORWARD, "forward"},
    {IDC_RELOAD, "reload"},
    {IDC_SAVE_PAGE, "savePage"},
    {IDC_VIEW_SOURCE, "viewSource"},
    {IDC_CONTENT_CONTEXT_INSPECTELEMENT, "inspect"},
});

// What Toasti doesn't offer (tasks/menus/build-common.md): printing, Google's
// extras (Lens, image search, Gemini, enhanced spell check, sending to
// devices), Cast, QR codes, reading mode, incognito and other profiles, a
// new window (Toasti shows windows as tabs), and the rows the shell has its
// own of (split view, Read later).
constexpr auto kLeftOut = base::MakeFixedFlatSet<int>({
    IDC_PRINT,
    IDC_ROUTE_MEDIA,
    IDC_SEND_TAB_TO_SELF,
    IDC_CONTENT_CONTEXT_SHARING_SUBMENU,
    IDC_CONTENT_CONTEXT_GENERATE_QR_CODE,
    IDC_CONTENT_CONTEXT_OPEN_IN_READING_MODE,
    IDC_CONTENT_CONTEXT_LISTEN_TO_THIS_PAGE,
    IDC_CONTENT_CONTEXT_OPENLINKOFFTHERECORD,
    IDC_CONTENT_CONTEXT_OPENLINKNEWWINDOW,
    IDC_CONTENT_CONTEXT_OPENLINKINPROFILE,
    IDC_CONTENT_CONTEXT_OPENLINKSPLITVIEW,
    IDC_CONTENT_CONTEXT_ADD_LINK_TO_READING_LIST,
    IDC_CONTENT_CONTEXT_SPELLING_TOGGLE,
    IDC_CONTENT_CONTEXT_LENS_REGION_SEARCH,
    IDC_CONTENT_CONTEXT_WEB_REGION_SEARCH,
    IDC_CONTENT_CONTEXT_SEARCHLENSFORIMAGE,
    IDC_CONTENT_CONTEXT_SEARCHLENSFORVIDEOFRAME,
    IDC_CONTENT_CONTEXT_SEARCHWEBFORIMAGE,
    IDC_CONTENT_CONTEXT_SEARCHWEBFORVIDEOFRAME,
    IDC_CONTENT_CONTEXT_GLIC,
    IDC_CONTENT_CONTEXT_GLICSHAREIMAGE,
    IDC_CONTENT_CONTEXT_GLIC_SMART_SUGGESTION,
    IDC_CONTENT_CONTEXT_RELOAD_GLIC,
    IDC_CONTENT_CONTEXT_ARCHIVE_GLIC,
    IDC_CONTENT_CONTEXT_ASK_GOOGLE_ABOUT_THIS_PAGE,
    IDC_CONTENT_CONTEXT_CONTEXTUAL_TASKS_SUBMENU,
    IDC_CONTENT_CONTEXT_INDIGO,
    IDC_CONTENT_CONTEXT_SAVE_TO_MEMORY_BANKS,
    IDC_CONTENT_CONTEXT_AUTOFILL_FALLBACK_PASSWORDS_IMPORT_PASSWORDS,
});

constexpr std::string_view kChromePrefix = "chrome:";

std::string IdOf(int command) {
  auto known = kIds.find(command);
  return known != kIds.end()
             ? std::string(known->second)
             : base::StrCat({kChromePrefix, base::NumberToString(command)});
}

base::DictValue Row(std::string_view id, std::u16string_view label,
                    bool enabled) {
  return base::DictValue()
      .Set("id", id)
      .Set("label", base::UTF16ToUTF8(gfx::RemoveAccelerator(label)))
      .Set("enabled", enabled);
}

bool IsSeparator(const base::Value& row) {
  return row.GetDict().FindBool("separator").value_or(false);
}

// Separators only between rows, one at a time.
void AddLine(base::ListValue& rows) {
  if (!rows.empty() && !IsSeparator(rows.back())) {
    rows.Append(base::DictValue().Set("separator", true));
  }
}

class ShellToolkit : public RenderViewContextMenuBase::ToolkitDelegate {
 public:
  explicit ShellToolkit(base::RepeatingClosure changed)
      : changed_(std::move(changed)) {}

  // RenderViewContextMenuBase::ToolkitDelegate:
  void Init(ui::SimpleMenuModel* menu_model) override {}
  void Cancel() override {}
  void UpdateMenuItem(int command_id,
                      bool enabled,
                      bool hidden,
                      const std::u16string& title) override {
    changed_.Run();
  }
  void RebuildMenu() override { changed_.Run(); }

 private:
  base::RepeatingClosure changed_;
};

}  // namespace

ShellMenuModel::ShellMenuModel(content::RenderFrameHost& frame,
                               const content::ContextMenuParams& params,
                               bool is_paste_enabled,
                               bool is_paste_and_match_style_enabled,
                               base::RepeatingClosure changed)
    : RenderViewContextMenu(frame,
                            params,
                            is_paste_enabled,
                            is_paste_and_match_style_enabled) {
  set_toolkit_delegate(std::make_unique<ShellToolkit>(std::move(changed)));
}

ShellMenuModel::~ShellMenuModel() {
  Close();
}

base::ListValue ShellMenuModel::Rows() const {
  return RowsOf(menu_model(), 0);
}

base::ListValue ShellMenuModel::RowsOf(const ui::MenuModel& model,
                                       int depth) const {
  base::ListValue rows;
  const bool web_link = params().link_url.SchemeIsHTTPOrHTTPS();
  for (size_t i = 0; i < model.GetItemCount(); ++i) {
    if (!model.IsVisibleAt(i)) {
      continue;
    }
    const ui::MenuModel::ItemType type = model.GetTypeAt(i);
    if (type == ui::MenuModel::TYPE_SEPARATOR) {
      AddLine(rows);
      continue;
    }
    const int command = model.GetCommandIdAt(i);
    if (type == ui::MenuModel::TYPE_TITLE || kLeftOut.contains(command)) {
      continue;
    }
    const std::string id = IdOf(command);
    base::DictValue row = Row(id, model.GetLabelAt(i), model.IsEnabledAt(i));
    if (id == "searchSelection") {
      // The shell searches with Toasti's engine, not Chrome's default one.
      row.Set("label",
              base::StrCat({"Search for \u201C",
                            base::UTF16ToUTF8(gfx::TruncateString(
                                params().selection_text, 50, gfx::WORD_BREAK)),
                            "\u201D"}));
    }
    if (type == ui::MenuModel::TYPE_CHECK ||
        type == ui::MenuModel::TYPE_RADIO) {
      row.Set("check", type == ui::MenuModel::TYPE_CHECK ? "box" : "radio");
      row.Set("checked", model.IsItemCheckedAt(i));
    }
    ui::Accelerator accelerator;
    if (model.GetAcceleratorAt(i, &accelerator)) {
      row.Set("keys", base::UTF16ToUTF8(accelerator.GetShortcutText()));
    }
    if (type == ui::MenuModel::TYPE_SUBMENU) {
      // Four levels at most, as the shell reads them.
      ui::MenuModel* submenu = model.GetSubmenuModelAt(i);
      if (!submenu || depth >= 3) {
        continue;
      }
      base::ListValue items = RowsOf(*submenu, depth + 1);
      if (items.empty()) {
        continue;
      }
      row.Set("items", std::move(items));
    }
    rows.Append(std::move(row));
    // Toasti's own ways to open a web link, after Chrome's.
    if (command == IDC_CONTENT_CONTEXT_OPENLINKNEWTAB && web_link) {
      rows.Append(Row("openLinkInGlance", u"Open Link in Glance", true));
      rows.Append(Row("openLinkInSplit", u"Open Link in Split View", true));
    }
    // The shell's find bar, with the page's other commands.
    if (command == IDC_SAVE_PAGE) {
      rows.Append(Row("find", u"Find on Page…", true));
    }
  }
  while (!rows.empty() && IsSeparator(rows.back())) {
    rows.erase(rows.end() - 1);
  }
  return rows;
}

bool ShellMenuModel::Run(std::string_view id) {
  std::optional<int> command;
  if (id.starts_with(kChromePrefix)) {
    int value = 0;
    if (base::StringToInt(id.substr(kChromePrefix.size()), &value)) {
      command = value;
    }
  } else {
    for (const auto& [each, name] : kIds) {
      if (name == id) {
        command = each;
        break;
      }
    }
  }
  if (!command || kLeftOut.contains(*command)) {
    return false;
  }
  // Only a row the menu shows, as Chrome would let it run now.
  ui::MenuModel* model = &menu_model_;
  size_t index = 0;
  if (!ui::MenuModel::GetModelAndIndexForCommandId(*command, &model, &index) ||
      !model->IsVisibleAt(index) || !model->IsEnabledAt(index)) {
    return false;
  }
  ExecuteCommand(*command, ui::EF_NONE);
  return true;
}

void ShellMenuModel::Close() {
  if (closed_) {
    return;
  }
  closed_ = true;
  MenuClosed(&menu_model_);
}

void ShellMenuModel::Show() {
  OnMenuWillShow(&menu_model_);
}

bool ShellMenuModel::GetAcceleratorForCommandId(
    int command_id,
    ui::Accelerator* accelerator) const {
  // As Views shows them (render_view_context_menu_views.cc).
  static constexpr auto kKeys =
      base::MakeFixedFlatMap<int, std::pair<ui::KeyboardCode, int>>({
          {IDC_BACK, {ui::VKEY_LEFT, ui::EF_ALT_DOWN}},
          {IDC_FORWARD, {ui::VKEY_RIGHT, ui::EF_ALT_DOWN}},
          {IDC_RELOAD, {ui::VKEY_R, ui::EF_CONTROL_DOWN}},
          {IDC_SAVE_PAGE, {ui::VKEY_S, ui::EF_CONTROL_DOWN}},
          {IDC_VIEW_SOURCE, {ui::VKEY_U, ui::EF_CONTROL_DOWN}},
          {IDC_CONTENT_CONTEXT_UNDO, {ui::VKEY_Z, ui::EF_CONTROL_DOWN}},
          {IDC_CONTENT_CONTEXT_REDO,
           {ui::VKEY_Z, ui::EF_SHIFT_DOWN | ui::EF_CONTROL_DOWN}},
          {IDC_CONTENT_CONTEXT_CUT, {ui::VKEY_X, ui::EF_CONTROL_DOWN}},
          {IDC_CONTENT_CONTEXT_COPY, {ui::VKEY_C, ui::EF_CONTROL_DOWN}},
          {IDC_CONTENT_CONTEXT_PASTE, {ui::VKEY_V, ui::EF_CONTROL_DOWN}},
          {IDC_CONTENT_CONTEXT_PASTE_AND_MATCH_STYLE,
           {ui::VKEY_V, ui::EF_SHIFT_DOWN | ui::EF_CONTROL_DOWN}},
          {IDC_CONTENT_CONTEXT_SELECTALL, {ui::VKEY_A, ui::EF_CONTROL_DOWN}},
          {IDC_CONTENT_CONTEXT_ROTATECCW, {ui::VKEY_OEM_4, ui::EF_CONTROL_DOWN}},
          {IDC_CONTENT_CONTEXT_ROTATECW, {ui::VKEY_OEM_6, ui::EF_CONTROL_DOWN}},
      });
  auto keys = kKeys.find(command_id);
  if (keys == kKeys.end()) {
    return false;
  }
  *accelerator = ui::Accelerator(keys->second.first, keys->second.second);
  return true;
}

void ReadPasteState(
    content::RenderFrameHost& frame,
    const content::ContextMenuParams& params,
    base::OnceCallback<void(bool paste, bool paste_plain)> ready) {
  // As ChromeWebContentsViewDelegateViews::BuildMenuAsync does.
  content::WebContents* contents =
      content::WebContents::FromRenderFrameHost(&frame);
  std::optional<ui::DataTransferEndpoint> destination;
  if (params.page_url.is_valid()) {
    destination.emplace(
        params.page_url,
        ui::DataTransferEndpointOptions{
            .notify_if_restricted = false,
            .off_the_record =
                contents->GetBrowserContext()->IsOffTheRecord(),
        });
  }
  ui::Clipboard* clipboard = ui::Clipboard::GetForCurrentThread();
  clipboard->ReadAvailableTypes(
      ui::ClipboardBuffer::kCopyPaste, destination,
      base::BindOnce(
          [](std::optional<ui::DataTransferEndpoint> destination,
             base::OnceCallback<void(bool, bool)> ready,
             std::vector<std::u16string> types) {
            const bool paste = !types.empty();
            ui::Clipboard::GetForCurrentThread()->GetAllAvailableFormats(
                ui::ClipboardBuffer::kCopyPaste, std::move(destination),
                base::BindOnce(
                    [](bool paste, base::OnceCallback<void(bool, bool)> ready,
                       base::flat_set<ui::ClipboardFormatType> formats) {
                      std::move(ready).Run(
                          paste, formats.contains(
                                     ui::ClipboardFormatType::PlainTextType()));
                    },
                    paste, std::move(ready)));
          },
          destination, std::move(ready)));
}

}  // namespace dashi
