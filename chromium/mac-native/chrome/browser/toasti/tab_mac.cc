// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/tab_mac.h"

#include <string>
#include <utility>

#include "base/base64.h"
#include "base/strings/utf_string_conversions.h"
#include "chrome/browser/favicon/favicon_utils.h"
#include "chrome/browser/history/history_tab_helper.h"
#include "content/public/browser/favicon_status.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/navigation_entry.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/web_contents.h"
#include "ui/gfx/codec/png_codec.h"
#include "ui/gfx/image/image_skia_rep.h"

namespace toasti {
namespace {
// Chromium selects and decodes the 16 DIP favicon. Send its Retina
// representation, with transparency, or explicitly clear the old icon.
std::string EncodeFavicon(const gfx::ImageSkia& image) {
  if (image.isNull())
    return {};
  const auto& bitmap = image.GetRepresentation(2.0f).GetBitmap();
  if (bitmap.drawsNothing() || bitmap.width() > 64 || bitmap.height() > 64)
    return {};
  auto png = gfx::PNGCodec::EncodeBGRASkBitmap(
      bitmap, /*discard_transparency=*/false);
  if (!png || png->empty())
    return {};
  return "data:image/png;base64," + base::Base64Encode(*png);
}
}  // namespace

Tab::Tab(std::unique_ptr<content::WebContents> page,
         base::RepeatingClosure update,
         base::RepeatingClosure layout)
    : content::WebContentsObserver(page.get()),
      owner_(std::move(page)),
      update_(std::move(update)),
      layout_(std::move(layout)) {
  // Toasti creates bare WebContents outside Chrome's normal tab helpers.
  favicon::CreateContentFaviconDriverForWebContents(owner_.get());
  HistoryTabHelper::CreateForWebContents(owner_.get());
  // It records nothing for contents outside a Browser's tab strip, and
  // Toasti's tabs have no Browser.
  HistoryTabHelper::FromWebContents(owner_.get())
      ->SetForceEligibleTabForTesting(true);
}

Tab::~Tab() {
  Observe(nullptr);
  owner_->SetDelegate(nullptr);
}

void Tab::TitleWasSet(content::NavigationEntry*) {
  update_.Run();
}

void Tab::DidStopLoading() {
  update_.Run();
}

void Tab::OnAudioStateChanged(bool) {
  update_.Run();
}

void Tab::PrimaryMainFrameRenderProcessGone(base::TerminationStatus) {
  update_.Run();
}

void Tab::RenderViewReady() {
  layout_.Run();
}

void Tab::PrimaryPageChanged(content::Page&) {
  layout_.Run();
  update_.Run();
}

void Tab::DidFinishNavigation(content::NavigationHandle* nav) {
  if (nav->IsInPrimaryMainFrame())
    update_.Run();
}

base::DictValue Tab::State(int id, bool active) {
  auto& nav = owner_->GetController();
  auto value =
      base::DictValue()
          .Set("id", id)
          .Set("window", 1)
          .Set("active", active)
          .Set("title", base::UTF16ToUTF8(owner_->GetTitle().substr(0, 4096)))
          .Set("url", owner_->GetVisibleURL().spec().substr(0, 65536))
          .Set("back", nav.CanGoBack())
          .Set("forward", nav.CanGoForward())
          .Set("loading", owner_->IsLoading())
          .Set("audible", owner_->IsCurrentlyAudible())
          .Set("muted", owner_->IsAudioMuted());
  // NavigationStateChanged also fires for icon downloads, replacements
  // and deletions. Never send every tab's PNG on every title update.
  gfx::ImageSkia image;
  auto* entry = nav.GetLastCommittedEntry();
  if (entry && entry == nav.GetVisibleEntry() && entry->GetFavicon().valid &&
      !entry->GetFavicon().image.IsEmpty()) {
    image = entry->GetFavicon().image.AsImageSkia();
  }
  if (!image.BackedBySameObjectAs(sent_favicon_)) {
    sent_favicon_ = image;
    value.Set("favicon", EncodeFavicon(image));
  }
  if (owner_->IsCrashed()) {
    value.Set("crashed",
              owner_->GetCrashedStatus() == base::TERMINATION_STATUS_OOM
                  ? "oom"
                  : "crashed");
  }
  return value;
}
}  // namespace toasti
