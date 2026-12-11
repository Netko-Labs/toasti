// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/restored_tabs.h"

#include "base/functional/bind.h"
#include "base/logging.h"
#include "base/memory/weak_ptr.h"
#include "base/task/single_thread_task_runner.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/sessions/session_restore.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/navigation_entry.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/restore_type.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_contents_observer.h"
#include "content/public/browser/web_contents_user_data.h"

namespace dashi {

namespace {

// What a restored tab keeps until the person uses it: its pages need a
// gesture to play sound (AutoplayPolicyFor).
class HeldAutoplay : public content::WebContentsObserver,
                     public content::WebContentsUserData<HeldAutoplay> {
 public:
  ~HeldAutoplay() override = default;

  bool held() const { return held_; }

  // content::WebContentsObserver:
  void FrameReceivedUserActivation(
      content::RenderFrameHost* render_frame_host) override {
    Release("the person used it");
  }
  void DidStartNavigation(content::NavigationHandle* navigation) override {
    // The restored page loading, or the page sending itself elsewhere, isn't
    // the person going somewhere: the next page they go to is.
    if (!navigation->IsInPrimaryMainFrame() || navigation->IsSameDocument() ||
        navigation->GetRestoreType() == content::RestoreType::kRestored ||
        (navigation->IsRendererInitiated() && !navigation->HasUserGesture())) {
      return;
    }
    Release("it goes to another page");
  }

 private:
  explicit HeldAutoplay(content::WebContents* contents)
      : content::WebContentsObserver(contents),
        content::WebContentsUserData<HeldAutoplay>(*contents) {}
  friend class content::WebContentsUserData<HeldAutoplay>;
  WEB_CONTENTS_USER_DATA_KEY_DECL();

  void Release(const char* why) {
    if (!held_) {
      return;
    }
    held_ = false;
    VLOG(0) << "dashi: a restored tab may play sound: " << why << " ("
            << web_contents()->GetVisibleURL().host() << ")";
    // Chrome's policy again, for the page shown now and the next.
    web_contents()->NotifyPreferencesChanged();
    // Not from inside the observer's own call.
    base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE, base::BindOnce(
                       [](base::WeakPtr<content::WebContents> contents) {
                         if (contents) {
                           contents->RemoveUserData(UserDataKey());
                         }
                       },
                       web_contents()->GetWeakPtr()));
  }

  bool held_ = true;
};

WEB_CONTENTS_USER_DATA_KEY_IMPL(HeldAutoplay);

// Whether session restore is bringing `contents` back: its history came
// from the session (every entry restored) while a restore of its profile
// runs. Tabs a restore opens for addresses on the command line, and tabs
// the person reopens (❖⇧T, TabRestoreService), aren't held.
bool IsSessionRestored(content::WebContents* contents) {
  Profile* profile =
      Profile::FromBrowserContext(contents->GetBrowserContext());
  content::NavigationController& history = contents->GetController();
  if (!profile || !SessionRestore::IsRestoring(profile) ||
      history.GetEntryCount() == 0) {
    return false;
  }
  for (int i = 0; i < history.GetEntryCount(); ++i) {
    if (!history.GetEntryAtIndex(i)->IsRestored()) {
      return false;
    }
  }
  return true;
}

}  // namespace

blink::mojom::AutoplayPolicy AutoplayPolicyFor(
    content::WebContents* contents,
    blink::mojom::AutoplayPolicy policy) {
  HeldAutoplay* held =
      contents ? HeldAutoplay::FromWebContents(contents) : nullptr;
  // A gesture on the media itself (Play), not only somewhere in the page,
  // and no exception for sites Chrome thinks the person plays often.
  return held && held->held()
             ? blink::mojom::AutoplayPolicy::kUserGestureRequired
             : policy;
}

RestoredTabs::RestoredTabs() {
  tracker_.Init();
}

RestoredTabs::~RestoredTabs() = default;

void RestoredTabs::OnTabStripModelChanged(
    TabStripModel* tab_strip_model,
    const TabStripModelChange& change,
    const TabStripSelectionChange& selection) {
  if (change.type() != TabStripModelChange::kInserted) {
    return;
  }
  for (const TabStripModelChange::ContentsWithIndex& inserted :
       change.GetInsert()->contents) {
    content::WebContents* contents = inserted.contents;
    if (!IsSessionRestored(contents) ||
        HeldAutoplay::FromWebContents(contents)) {
      continue;
    }
    HeldAutoplay::CreateForWebContents(contents);
    VLOG(0) << "dashi: a restored tab plays sound only once the person uses "
               "it ("
            << contents->GetVisibleURL().host() << ")";
    // Before its page loads: the renderer gets the held policy.
    contents->NotifyPreferencesChanged();
  }
}

bool RestoredTabs::ShouldTrackBrowser(BrowserWindowInterface* browser) {
  return browser->GetType() == BrowserWindowInterface::TYPE_NORMAL;
}

}  // namespace dashi
