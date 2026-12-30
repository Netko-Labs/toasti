// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/extension_events_mac.h"

#include <memory>
#include <optional>
#include <utility>

#include "base/functional/bind.h"
#include "base/values.h"
#include "chrome/browser/extensions/extension_tab_util.h"
#include "components/sessions/content/session_tab_helper.h"
#include "content/public/browser/web_contents.h"
#include "extensions/browser/event_router.h"
#include "extensions/browser/extension_event_histogram_value.h"
#include "extensions/common/mojom/context_type.mojom.h"
#include "third_party/blink/public/mojom/favicon/favicon_url.mojom.h"

namespace toasti {
namespace {
namespace events = extensions::events;
namespace tabs = extensions::api::tabs;
using extensions::EventRouter;

// The event about `page`, its tab written for each extension that listens:
// one without the permission doesn't see where the tab is.
void SendTab(events::HistogramValue histogram,
             const char* name,
             content::WebContents* page,
             std::set<std::string> changed) {
  auto* profile = page->GetBrowserContext();
  auto event = std::make_unique<extensions::Event>(histogram, name, nullptr,
                                                   profile);
  event->user_gesture = EventRouter::UserGestureState::kNotEnabled;
  event->will_dispatch_callback = base::BindRepeating(
      [](content::WebContents* page, const std::set<std::string>& changed,
         content::BrowserContext*, extensions::mojom::ContextType context,
         const extensions::Extension* extension, const base::DictValue*,
         std::optional<base::ListValue>& args,
         extensions::mojom::EventFilteringInfoPtr&, bool*) {
        auto tab = ExtensionTab(page, extension, context).ToValue();
        args.emplace();
        if (!changed.empty()) {
          base::DictValue values;
          for (const auto& property : changed) {
            if (const auto* value = tab.Find(property)) {
              values.Set(property, value->Clone());
            }
          }
          args->Append(ExtensionTabId(page));
          args->Append(std::move(values));
        }
        args->Append(std::move(tab));
        return true;
      },
      page, std::move(changed));
  EventRouter::Get(profile)->BroadcastEvent(std::move(event));
}

void Send(events::HistogramValue histogram,
          const char* name,
          content::BrowserContext* context,
          base::ListValue args) {
  auto data = base::MakeRefCounted<extensions::EventArgs>();
  data->data = std::move(args);
  EventRouter::Get(context)->BroadcastEvent(std::make_unique<extensions::Event>(
      histogram, name, std::move(data), context));
}
}  // namespace

int ExtensionTabId(content::WebContents* page) {
  return extensions::ExtensionTabUtil::GetTabId(page);
}

tabs::Tab ExtensionTab(content::WebContents* page,
                       const extensions::Extension* extension,
                       extensions::mojom::ContextType context) {
  using Util = extensions::ExtensionTabUtil;
  return Util::CreateTabObject(
      page, Util::GetScrubTabBehavior(extension, context, page), extension);
}

ExtensionTabEvents::ExtensionTabEvents(content::WebContents* page,
                                       base::OnceClosure closed)
    : content::WebContentsObserver(page),
      tab_(ExtensionTabId(page)),
      window_(extensions::ExtensionTabUtil::GetWindowIdOfTab(page)),
      closed_(std::move(closed)) {
  SendTab(events::TABS_ON_CREATED, tabs::OnCreated::kEventName, page, {});
}

ExtensionTabEvents::~ExtensionTabEvents() = default;

void ExtensionTabEvents::Activated() {
  Send(events::TABS_ON_ACTIVATED, tabs::OnActivated::kEventName,
       web_contents()->GetBrowserContext(),
       base::ListValue().Append(
           base::DictValue().Set("tabId", tab_).Set("windowId", window_)));
}

void ExtensionTabEvents::NavigationEntryCommitted(
    const content::LoadCommittedDetails&) {
  loading_ = true;
  Loaded();
}

void ExtensionTabEvents::DidStopLoading() {
  // Later frames load and stop too. Only the page's own load counts.
  if (std::exchange(loading_, false)) {
    Loaded();
  }
}

void ExtensionTabEvents::TitleWasSet(content::NavigationEntry*) {
  Updated({"title"});
}

void ExtensionTabEvents::DidUpdateFaviconURL(
    content::RenderFrameHost*,
    const std::vector<blink::mojom::FaviconURLPtr>&,
    blink::mojom::FaviconUpdateReason) {
  Updated({"favIconUrl"});
}

void ExtensionTabEvents::OnAudioStateChanged(bool) {
  Updated({"audible"});
}

void ExtensionTabEvents::DidUpdateAudioMutingState(bool) {
  Updated({"mutedInfo"});
}

void ExtensionTabEvents::WebContentsDestroyed() {
  Send(events::TABS_ON_REMOVED, tabs::OnRemoved::kEventName,
       web_contents()->GetBrowserContext(),
       base::ListValue().Append(tab_).Append(base::DictValue()
                                                 .Set("windowId", window_)
                                                 .Set("isWindowClosing",
                                                      false)));
  std::move(closed_).Run();
}

void ExtensionTabEvents::Loaded() {
  std::set<std::string> changed{"status"};
  if (web_contents()->GetURL() != url_) {
    url_ = web_contents()->GetURL();
    changed.insert("url");
  }
  Updated(std::move(changed));
}

void ExtensionTabEvents::Updated(std::set<std::string> properties) {
  SendTab(events::TABS_ON_UPDATED, tabs::OnUpdated::kEventName, web_contents(),
          std::move(properties));
}
}  // namespace toasti
