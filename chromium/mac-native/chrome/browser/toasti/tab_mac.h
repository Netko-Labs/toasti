// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_TAB_MAC_H_
#define CHROME_BROWSER_TOASTI_TAB_MAC_H_

#include <memory>

#include "base/functional/callback.h"
#include "base/values.h"
#include "content/public/browser/web_contents_observer.h"
#include "ui/gfx/image/image_skia.h"

namespace toasti {

// One page of the browser's, and what the shell is told about it.
class Tab final : public content::WebContentsObserver {
 public:
  Tab(std::unique_ptr<content::WebContents> page,
      base::RepeatingClosure update,
      base::RepeatingClosure layout);
  ~Tab() override;

  base::DictValue State(int id, bool active);

 private:
  void TitleWasSet(content::NavigationEntry*) override;
  void DidStopLoading() override;
  void OnAudioStateChanged(bool) override;
  void PrimaryMainFrameRenderProcessGone(base::TerminationStatus) override;
  void RenderViewReady() override;
  void PrimaryPageChanged(content::Page&) override;
  void DidFinishNavigation(content::NavigationHandle* nav) override;

  gfx::ImageSkia sent_favicon_;
  std::unique_ptr<content::WebContents> owner_;
  base::RepeatingClosure update_;
  base::RepeatingClosure layout_;
};
}  // namespace toasti
#endif
