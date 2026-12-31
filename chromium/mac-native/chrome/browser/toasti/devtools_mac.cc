// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/devtools_mac.h"

#include <memory>
#include <utility>

#include "base/memory/weak_ptr.h"
#include "base/strings/strcat.h"
#include "base/supports_user_data.h"
#include "chrome/browser/devtools/devtools_window.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/webui/devtools/devtools_ui.h"
#include "components/sessions/content/session_tab_helper.h"
#include "content/public/browser/devtools_agent_host.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/page_navigator.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_contents_delegate.h"
#include "ui/base/page_transition_types.h"
#include "ui/base/window_open_disposition.h"
#include "url/origin.h"

namespace toasti {
namespace {
const char kInspected[] = "toasti-inspected";

struct Inspected final : base::SupportsUserData::Data {
  explicit Inspected(base::WeakPtr<content::WebContents> page) : page(page) {}
  base::WeakPtr<content::WebContents> page;
};

// As DevToolsWindow::GetDevToolsURL makes it, never docked.
GURL Address(bool is_at_elements) {
  return DevToolsUIBindings::SanitizeFrontendURL(GURL(
      base::StrCat({"devtools://devtools/bundled/devtools_app.html?remoteBase=",
                    DevToolsUI::GetRemoteBaseURL().spec(), "&targetType=tab",
                    is_at_elements ? "&panel=elements" : ""})));
}
}  // namespace

void DevTools::Open(ExtensionWindow::Tabs* tabs,
                    Contents* inspected,
                    bool is_at_elements) {
  for (auto* page : tabs->Opened()) {
    if (InspectedBy(page) == inspected)
      return tabs->ShowPage(page);
  }
  auto* profile = Profile::FromBrowserContext(inspected->GetBrowserContext());
  if (!DevToolsWindow::AllowDevToolsFor(profile, inspected))
    return;
  Contents::CreateParams params(profile);
  params.initially_hidden = true;
  auto created = Contents::Create(params);
  created->SetUserData(kInspected,
                       std::make_unique<Inspected>(inspected->GetWeakPtr()));
  auto* page = tabs->AdoptPage(std::move(created), /*background=*/false);
  page->GetController().LoadURL(Address(is_at_elements), content::Referrer(),
                                ui::PAGE_TRANSITION_AUTO_TOPLEVEL, {});
  auto* bindings = DevToolsUIBindings::ForWebContents(page);
  if (!bindings) {
    if (auto* delegate = page->GetDelegate())
      delegate->CloseContents(page);
    return;
  }
  bindings->SetDelegate(new DevTools(tabs, page));
  bindings->AttachTo(content::DevToolsAgentHost::GetOrCreateForTab(inspected));
}

content::WebContents* DevTools::InspectedBy(Contents* tools) {
  auto* data = static_cast<Inspected*>(tools->GetUserData(kInspected));
  return data ? data->page.get() : nullptr;
}

bool DevTools::IsTab(Contents* page) {
  return ExtensionWindow::Get() &&
         sessions::SessionTabHelper::FromWebContents(page);
}

DevTools::DevTools(ExtensionWindow::Tabs* tabs, Contents* page)
    : tabs_(tabs), page_(page) {}

DevTools::~DevTools() = default;

content::WebContents* DevTools::GetInspectedWebContents() {
  return InspectedBy(page_);
}

void DevTools::ActivateWindow() {
  tabs_->ShowPage(page_);
}

void DevTools::CloseWindow() {
  if (auto* delegate = page_->GetDelegate())
    delegate->CloseContents(page_);
}

void DevTools::OpenInNewTab(const std::string& url,
                            const std::optional<std::string>& initiator_id) {
  auto* delegate = page_->GetDelegate();
  if (!delegate)
    return;
  auto params = content::OpenURLParams::CreateBrowserInitiated(
      GURL(url), WindowOpenDisposition::kNewForegroundTab,
      ui::PAGE_TRANSITION_LINK);
  // The inspected page can choose the address: never as if it were typed
  // (https://crbug.com/554558674).
  params.initiator_origin = url::Origin();
  delegate->OpenURLFromTab(page_, params, {});
}

void DevTools::InspectedContentsClosing() {
  CloseWindow();
}

infobars::ContentInfoBarManager* DevTools::GetInfoBarManager() {
  return nullptr;
}

int DevTools::GetDockStateForLogging() {
  return 0;
}

int DevTools::GetOpenedByForLogging() {
  return 0;
}

int DevTools::GetClosedByForLogging() {
  return 0;
}
}  // namespace toasti
