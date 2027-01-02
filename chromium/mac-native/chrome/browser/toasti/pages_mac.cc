// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/pages_mac.h"

#include <utility>

#include "base/task/single_thread_task_runner.h"
#include "chrome/browser/profiles/keep_alive/profile_keep_alive_types.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/toasti/devtools_mac.h"
#include "chrome/browser/toasti/extension_popup_mac.h"
#include "chrome/browser/toasti/library_mac.h"
#include "chrome/browser/toasti/tab_mac.h"
#include "content/public/browser/devtools_agent_host.h"
#include "content/public/browser/file_select_listener.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/page_navigator.h"
#include "content/public/browser/render_widget_host_view.h"
#include "content/public/browser/web_contents.h"
#include "ui/base/page_transition_types.h"
#include "ui/base/window_open_disposition.h"

namespace toasti {

Pages::Pages(Profile* profile)
    : profile_(profile),
      keep_alive_(profile, ProfileKeepAliveOrigin::kAppWindow),
      window_(std::make_unique<ExtensionWindow>(this, profile)) {
  content::toasti::SetClient(this);
  StartReading();
  library_ = std::make_unique<Library>(this, profile);
}

Pages::~Pages() {
  ClosePages();
}

void Pages::ClosePages() {
  content::toasti::SetClient(nullptr);
  weak_.InvalidateWeakPtrs();
  popup_.reset();
  closing_.reset();
  CancelFiles(0);
  CancelExtensions(0);
  CancelMenu();
  // Closing one asks what the others are.
  std::exchange(tabs_, {}).clear();
  window_.reset();
}

int Pages::NextRequest() {
  return NextId();
}

int Pages::ActiveTab() {
  return active_;
}

int Pages::TabOf(Contents* page) {
  for (auto& [id, tab] : tabs_) {
    if (tab->web_contents() == page)
      return id;
  }
  return 0;
}

void Pages::Request(base::DictValue message) {
  Send(message);
}

void Pages::Inspect(content::RenderFrameHost& frame, gfx::Point at) {
  auto* page = Contents::FromRenderFrameHost(&frame);
  content::DevToolsAgentHost::GetOrCreateForTab(page)->InspectElement(
      &frame, at.x(), at.y());
  DevTools::Open(this, page, /*is_at_elements=*/true);
}

void Pages::Notify(Contents* page, base::DictValue message) {
  const bool is_popup = popup_ && popup_->page() == page;
  message.Set("tab", is_popup ? active_ : TabOf(page));
  message.Set("title",
              page->GetLastCommittedURL().DeprecatedGetOriginAsURL().spec());
  Send(message);
}

std::vector<content::WebContents*> Pages::Opened() const {
  std::vector<Contents*> pages;
  for (const auto& [id, tab] : tabs_)
    pages.push_back(tab->web_contents());
  return pages;
}

content::WebContents* Pages::ActivePage() const {
  return Get(active_);
}

gfx::Size Pages::PageSize() const {
  return size_;
}

content::WebContents* Pages::AdoptPage(std::unique_ptr<Contents> page,
                                       bool background) {
  int id = ++next_;
  auto* ptr = page.get();
  tabs_[id] = std::make_unique<Tab>(
      std::move(page), base::BindRepeating(&Pages::Changed, weak_.GetWeakPtr()),
      base::BindRepeating(&Pages::Layout, weak_.GetWeakPtr(), id));
  ptr->SetDelegate(this);
  window_->Attach(ptr);
  if (background && active_)
    ptr->WasHidden();
  else
    Activate(id);
  Changed();
  return ptr;
}

void Pages::ShowPage(Contents* page) {
  Activate(TabOf(page));
}

void Pages::NavigationStateChanged(Contents*, content::InvalidateTypes) {
  Changed();
}

void Pages::CloseContents(Contents* page) {
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE,
      base::BindOnce(&Pages::Close, weak_.GetWeakPtr(), TabOf(page)));
}

content::WebContents* Pages::OpenURLFromTab(
    Contents* source,
    const content::OpenURLParams& params,
    base::OnceCallback<void(content::NavigationHandle&)> callback) {
  if (!ExtensionWindow::CanOpen(params.url) || params.url.SchemeIsFile())
    return nullptr;
  auto* target = source;
  if (params.disposition != WindowOpenDisposition::kCurrentTab) {
    if (params.disposition != WindowOpenDisposition::kNewBackgroundTab &&
        params.disposition != WindowOpenDisposition::kNewForegroundTab &&
        params.disposition != WindowOpenDisposition::kNewPopup &&
        params.disposition != WindowOpenDisposition::kNewWindow)
      return nullptr;
    target =
        Create(params.disposition == WindowOpenDisposition::kNewBackgroundTab);
  }
  if (!target)
    return nullptr;
  auto nav = target->GetController().LoadURLWithParams(
      content::NavigationController::LoadURLParams(params));
  if (nav && callback)
    std::move(callback).Run(*nav);
  return target;
}

content::WebContents* Pages::AddNewContents(Contents*,
                                            std::unique_ptr<Contents> page,
                                            const GURL&,
                                            WindowOpenDisposition disposition,
                                            const blink::mojom::WindowFeatures&,
                                            bool user_gesture,
                                            bool* blocked) {
  if (!user_gesture) {
    if (blocked)
      *blocked = true;
    return nullptr;
  }
  return AdoptPage(std::move(page),
                   disposition == WindowOpenDisposition::kNewBackgroundTab);
}

content::JavaScriptDialogManager* Pages::GetJavaScriptDialogManager(Contents*) {
  return this;
}

bool Pages::HandleContextMenu(content::RenderFrameHost& frame,
                              const content::ContextMenuParams& params) {
  OpenMenu(frame, params);
  return true;
}

void Pages::RunFileChooser(content::RenderFrameHost* frame,
                           scoped_refptr<content::FileSelectListener> listener,
                           const blink::mojom::FileChooserParams& params) {
  Choose(frame, std::move(listener), params);
}

bool Pages::Present(content::RenderWidgetHostView* widget,
                    uint32_t context,
                    gfx::Size pixels,
                    float scale) {
  const auto layer = [&](const char* type) {
    return base::DictValue()
        .Set("type", type)
        .Set("tab", active_)
        .Set("context", static_cast<double>(context))
        .Set("width", pixels.width())
        .Set("height", pixels.height())
        .Set("scale", scale);
  };
  const bool is_drawn = context && !pixels.IsEmpty();
  if (popup_ && popup_->page()->GetRenderWidgetHostView() == widget) {
    if (is_drawn && popup_->IsNewLayer(context, pixels))
      Send(layer("popup").Set("extension", popup_->extension()));
    return is_drawn;
  }
  auto* page = Get(active_);
  if (!page || page->GetRenderWidgetHostView() != widget)
    return false;
  if (!is_drawn) {
    if (std::exchange(context_, 0))
      Send(base::DictValue().Set("type", "clear").Set("tab", active_));
    return false;
  }
  if (context != context_ || pixels != pixels_) {
    context_ = context;
    pixels_ = pixels;
    Send(layer("layer"));
  }
  return true;
}

content::WebContents* Pages::Get(int id) const {
  auto it = tabs_.find(id);
  return it == tabs_.end() ? nullptr : it->second->web_contents();
}

content::WebContents* Pages::Create(bool background) {
  Contents::CreateParams params(profile_);
  params.initially_hidden = true;
  return AdoptPage(Contents::Create(params), background);
}

void Pages::Layout(int id) {
  auto* page = Get(id);
  if (!page || id != active_)
    return;
  page->Resize(gfx::Rect(size_));
  if (auto* widget = page->GetRenderWidgetHostView()) {
    content::toasti::Layout(widget, gfx::Rect(origin_, size_), scale_,
                            focused_);
  }
}

void Pages::Activate(int id) {
  if (id == active_ || !Get(id))
    return;
  ClosePopup();
  CancelMenu();
  if (auto* old = Get(active_))
    old->WasHidden();
  active_ = id;
  context_ = 0;
  Send(base::DictValue().Set("type", "clear").Set("tab", active_));
  Layout(id);
  Get(id)->UpdateWebContentsVisibility(content::Visibility::VISIBLE);
  window_->Activated(Get(id));
  Changed();
}

void Pages::Close(int id) {
  if (!Get(id))
    return;
  // An extension or the page itself closed it: Toasti always has a tab.
  if (tabs_.size() == 1)
    window_->Open(GURL(), /*background=*/false);
  CancelDialogs(Get(id), true);
  CancelFiles(id);
  CancelExtensions(id);
  if (active_ == id) {
    ClosePopup();
    CancelMenu();
    active_ = 0;
  }
  // Closing the developer tools goes back to their page.
  const int inspected = TabOf(DevTools::InspectedBy(Get(id)));
  tabs_.erase(id);
  if (!active_)
    Activate(Get(inspected) ? inspected : tabs_.rbegin()->first);
  Changed();
}

void Pages::Changed() {
  if (pending_)
    return;
  pending_ = true;
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE, base::BindOnce(&Pages::Publish, weak_.GetWeakPtr()));
}

void Pages::Publish() {
  pending_ = false;
  base::ListValue list;
  for (auto& [id, tab] : tabs_) {
    auto state = tab->State(id, id == active_);
    if (auto* inspected = DevTools::InspectedBy(tab->web_contents()))
      state.Set("inspects", TabOf(inspected));
    list.Append(std::move(state));
  }
  Send(base::DictValue().Set("type", "tabs").Set("tabs", std::move(list)));
}

void Pages::ClosePopup() {
  if (!popup_)
    return;
  CancelDialogs(popup_->page(), true);
  // It can be what asked, from inside its page's callbacks: a link it opened
  // as a tab.
  closing_ = std::move(popup_);
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE, base::BindOnce([](base::WeakPtr<Pages> self) {
                   if (self)
                     self->closing_.reset();
                 },
                 weak_.GetWeakPtr()));
  Send(base::DictValue().Set("type", "popupClosed").Set("tab", active_));
}
}  // namespace toasti
