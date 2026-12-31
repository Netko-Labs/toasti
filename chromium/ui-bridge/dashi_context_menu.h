// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_CONTEXT_MENU_H_
#define CHROME_BROWSER_DASHI_DASHI_CONTEXT_MENU_H_

#include <memory>
#include <string_view>

#include "base/functional/callback.h"
#include "base/values.h"
#include "build/build_config.h"
#include "chrome/browser/renderer_context_menu/render_view_context_menu.h"

namespace content {
struct ContextMenuParams;
class RenderFrameHost;
}  // namespace content

namespace dashi {

// Chrome's own context menu (`RenderViewContextMenu`): its rows, checks,
// submenus, late updates and commands, with the rows sent to the shell
// (docs/bridge.md, "Context menu rows") in place of Views drawing them.
class ShellMenuModel : public RenderViewContextMenu {
 public:
  // `changed` runs after Chrome changes the rows while the menu shows
  // (spelling suggestions arrive late).
  ShellMenuModel(content::RenderFrameHost& frame,
                 const content::ContextMenuParams& params,
                 bool is_paste_enabled,
                 bool is_paste_and_match_style_enabled,
                 base::RepeatingClosure changed);
  ShellMenuModel(const ShellMenuModel&) = delete;
  ShellMenuModel& operator=(const ShellMenuModel&) = delete;
  ~ShellMenuModel() override;

  // The rows to show, as the protocol writes them: Chrome's visible rows in
  // its words, with today's ids for those the shell words itself, Toasti's
  // own (Glance, split, find) where they go, and without what Toasti doesn't
  // offer.
  base::ListValue Rows() const;

  // Runs Chrome's row `id` (one of Rows), when it is still shown and
  // enabled; false when it isn't Chrome's to run.
  bool Run(std::string_view id);

  // The menu closed, run or not (Chrome tells the page and its observers).
  void Close();

  // RenderViewContextMenuBase: the menu is about to show.
  void Show() override;

#if BUILDFLAG(IS_MAC)
  // RenderViewContextMenu: Reload and Save Page ask for a Browser, which
  // Toasti's tabs on the Mac don't have.
  bool IsCommandIdEnabled(int command_id) const override;
  void ExecuteCommand(int command_id, int event_flags) override;
#endif

 private:
  // ui::SimpleMenuModel::Delegate:
  bool GetAcceleratorForCommandId(int command_id,
                                  ui::Accelerator* accelerator) const override;

  base::ListValue RowsOf(const ui::MenuModel& model, int depth) const;

  bool closed_ = false;
};

// Reads whether the clipboard can be pasted (anything, and plain text) as
// Chrome does before it builds a menu, then runs `ready` with them.
void ReadPasteState(content::RenderFrameHost& frame,
                    const content::ContextMenuParams& params,
                    base::OnceCallback<void(bool paste, bool paste_plain)> ready);

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_CONTEXT_MENU_H_
