// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_EXTENSION_EVENTS_MAC_H_
#define CHROME_BROWSER_TOASTI_EXTENSION_EVENTS_MAC_H_

#include <set>
#include <string>
#include <vector>

#include "base/functional/callback.h"
#include "chrome/common/extensions/api/tabs.h"
#include "content/public/browser/web_contents_observer.h"
#include "extensions/common/mojom/context_type.mojom-forward.h"
#include "url/gurl.h"

namespace extensions {
class Extension;
}

namespace toasti {

int ExtensionTabId(content::WebContents* page);

// `page` as chrome.tabs describes it to `extension`, without what it may not
// see.
extensions::api::tabs::Tab ExtensionTab(
    content::WebContents* page,
    const extensions::Extension* extension,
    extensions::mojom::ContextType context);

// chrome.tabs.onCreated, onUpdated, onActivated and onRemoved for one tab, as
// upstream's TabsEventRouter sends them for a Browser's.
class ExtensionTabEvents final : public content::WebContentsObserver {
 public:
  // `closed` runs once the page is gone and may delete this.
  ExtensionTabEvents(content::WebContents* page, base::OnceClosure closed);
  ~ExtensionTabEvents() override;

  void Activated();

 private:
  void NavigationEntryCommitted(
      const content::LoadCommittedDetails& details) override;
  void DidStopLoading() override;
  void TitleWasSet(content::NavigationEntry* entry) override;
  void DidUpdateFaviconURL(
      content::RenderFrameHost* frame,
      const std::vector<blink::mojom::FaviconURLPtr>& candidates,
      blink::mojom::FaviconUpdateReason reason) override;
  void OnAudioStateChanged(bool audible) override;
  void DidUpdateAudioMutingState(bool muted) override;
  void WebContentsDestroyed() override;

  void Loaded();
  void Updated(std::set<std::string> properties);

  const int tab_;
  const int window_;
  base::OnceClosure closed_;
  GURL url_;
  bool loading_ = false;
};
}  // namespace toasti
#endif
