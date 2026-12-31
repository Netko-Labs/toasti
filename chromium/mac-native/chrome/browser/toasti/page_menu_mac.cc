// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/page_menu_mac.h"

#include <string>
#include <utility>

#include "base/functional/bind.h"
#include "base/memory/raw_ptr.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/single_thread_task_runner.h"
#include "chrome/browser/dashi/dashi_context_menu.h"
#include "chrome/browser/ui/tab_contents/chrome_web_contents_menu_helper.h"
#include "content/public/browser/context_menu_params.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_contents_observer.h"
#include "third_party/blink/public/mojom/context_menu/context_menu.mojom.h"

namespace toasti {
namespace {
// The most of a selection the request carries.
constexpr size_t kSelectionMax = 1000;

content::RenderFrameHost* FrameOf(const content::WeakDocumentPtr& document) {
  auto* frame = document.AsRenderFrameHostIfValid();
  return frame && frame->IsActive() && frame->IsRenderFrameLive() ? frame
                                                                  : nullptr;
}
}  // namespace

class PageMenus::Menu final : public content::WebContentsObserver {
 public:
  Menu(PageMenus* owner,
       int id,
       content::RenderFrameHost& frame,
       const content::ContextMenuParams& params,
       bool can_paste,
       bool can_paste_plain)
      : content::WebContentsObserver(
            content::WebContents::FromRenderFrameHost(&frame)),
        id_(id),
        at_(params.x, params.y),
        owner_(owner),
        document_(frame.GetWeakDocumentPtr()),
        model_(frame,
               params,
               can_paste,
               can_paste_plain,
               base::BindRepeating(&Menu::Changed, base::Unretained(this))) {
    model_.Init();
    model_.Show();
    rows_ = model_.Rows();
  }

  int id() const { return id_; }
  const base::ListValue& rows() const { return rows_; }

  // Only on the document it was asked from.
  void Run(const std::string& choice) {
    auto* frame = FrameOf(document_);
    if (!frame)
      return;
    // Chrome's own row opens a window of Chrome's.
    if (choice == "inspect")
      owner_->Inspect(*frame, at_);
    else
      model_.Run(choice);
  }

 private:
  // Chromium changed the rows while the menu shows: the shell gets them
  // again, once for a burst of changes.
  void Changed() {
    if (std::exchange(is_changed_, true))
      return;
    base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE, base::BindOnce(&Menu::SendRows, weak_.GetWeakPtr()));
  }

  void SendRows() {
    is_changed_ = false;
    auto rows = model_.Rows();
    if (rows == rows_)
      return;
    rows_ = rows.Clone();
    owner_->Request(base::DictValue()
                        .Set("type", "menuUpdate")
                        .Set("id", id_)
                        .Set("items", std::move(rows)));
  }

  // Deletes this once the document is gone.
  void Check() {
    if (!FrameOf(document_))
      owner_->CancelMenu();
  }

  void RenderFrameDeleted(content::RenderFrameHost*) override { Check(); }
  void RenderFrameHostChanged(content::RenderFrameHost*,
                              content::RenderFrameHost*) override {
    Check();
  }
  void PrimaryPageChanged(content::Page&) override { Check(); }

  const int id_;
  const gfx::Point at_;
  raw_ptr<PageMenus> owner_;
  content::WeakDocumentPtr document_;
  bool is_changed_ = false;
  dashi::ShellMenuModel model_;
  base::ListValue rows_;
  base::WeakPtrFactory<Menu> weak_{this};
};

PageMenus::PageMenus() = default;
PageMenus::~PageMenus() = default;

void PageMenus::OpenMenu(content::RenderFrameHost& frame,
                         const content::ContextMenuParams& params) {
  CancelMenu();
  const auto full = AddContextMenuParamsPropertiesFromPreferences(
      content::WebContents::FromRenderFrameHost(&frame), params);
  dashi::ReadPasteState(frame, full,
                        base::BindOnce(&PageMenus::Show, building_.GetWeakPtr(),
                                       frame.GetWeakDocumentPtr(), full));
}

void PageMenus::Show(content::WeakDocumentPtr document,
                     const content::ContextMenuParams& params,
                     bool can_paste,
                     bool can_paste_plain) {
  auto* frame = FrameOf(document);
  const int tab =
      frame ? TabOf(content::WebContents::FromRenderFrameHost(frame)) : 0;
  if (!tab)
    return;
  menu_ = std::make_unique<Menu>(this, NextRequest(), *frame, params, can_paste,
                                 can_paste_plain);
  if (menu_->rows().empty()) {
    menu_.reset();
    return;
  }
  // The link as the page wrote it, and no picture that is its own address.
  const GURL& link = params.unfiltered_link_url.is_valid()
                         ? params.unfiltered_link_url
                         : params.link_url;
  const bool is_image =
      params.media_type == blink::mojom::ContextMenuDataMediaType::kImage &&
      params.src_url.is_valid() && !params.src_url.SchemeIs("data");
  Request(base::DictValue()
              .Set("type", "menu")
              .Set("id", menu_->id())
              .Set("tab", tab)
              .Set("x", params.x)
              .Set("y", params.y)
              .Set("link", params.link_url.is_valid() ? link.spec() : "")
              .Set("image", is_image ? params.src_url.spec() : "")
              .Set("selection", base::UTF16ToUTF8(params.selection_text.substr(
                                    0, kSelectionMax)))
              .Set("items", menu_->rows().Clone()));
}

bool PageMenus::AnswerMenu(const base::DictValue& data) {
  if (!menu_ || data.FindInt("id") != menu_->id())
    return false;
  // What it runs can close the menu that shows: another tab opens.
  auto menu = std::move(menu_);
  if (const auto* choice = data.FindString("choice"))
    menu->Run(*choice);
  return true;
}

void PageMenus::CancelMenu() {
  building_.InvalidateWeakPtrs();
  if (auto menu = std::move(menu_)) {
    Request(base::DictValue().Set("type", "dismiss").Set("id", menu->id()));
  }
}
}  // namespace toasti
