// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_PAGE_MENU_MAC_H_
#define CHROME_BROWSER_TOASTI_PAGE_MENU_MAC_H_

#include <memory>

#include "base/memory/weak_ptr.h"
#include "base/values.h"
#include "content/public/browser/weak_document_ptr.h"
#include "ui/gfx/geometry/point.h"

namespace content {
struct ContextMenuParams;
class RenderFrameHost;
class WebContents;
}  // namespace content

namespace toasti {

// A page's context menu, drawn by the shell: the `menu` request
// (docs/bridge.md, "Popups and dialogs"). One at a time.
class PageMenus {
 public:
  PageMenus();
  virtual ~PageMenus();

 protected:
  void OpenMenu(content::RenderFrameHost& frame,
                const content::ContextMenuParams& params);
  // False when the answer is for another kind of request.
  bool AnswerMenu(const base::DictValue& data);
  // Closes the one that shows, and forgets one still being built.
  void CancelMenu();

  virtual int NextRequest() = 0;
  virtual int TabOf(content::WebContents* page) = 0;
  virtual void Request(base::DictValue message) = 0;
  // Opens the developer tools at the element there.
  virtual void Inspect(content::RenderFrameHost& frame, gfx::Point at) = 0;

 private:
  class Menu;

  void Show(content::WeakDocumentPtr document,
            const content::ContextMenuParams& params,
            bool can_paste,
            bool can_paste_plain);

  std::unique_ptr<Menu> menu_;
  base::WeakPtrFactory<PageMenus> building_{this};
};
}  // namespace toasti
#endif
