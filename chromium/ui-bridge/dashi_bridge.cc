// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).
// conventions: >300 lines — one bridge and all it observes; split when next touched

#include "chrome/browser/dashi/dashi_bridge.h"

#include "chrome/browser/dashi/dashi_bookmarks.h"
#include "chrome/browser/dashi/dashi_extensions.h"
#include "chrome/browser/dashi/dashi_languages.h"
#include "chrome/browser/dashi/dashi_library.h"
#include "chrome/browser/dashi/dashi_shell_ui.h"
#include "chrome/browser/dashi/dashi_site.h"
#include "printing/buildflags/buildflags.h"

#if BUILDFLAG(ENABLE_PRINT_PREVIEW)
#include "chrome/browser/dashi/dashi_print.h"
#endif
#include "chrome/browser/dashi/dashi_reading_list.h"

#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

#include <algorithm>
#include <cstring>
#include <utility>
#include <vector>

#include "base/containers/span.h"
#include "base/functional/bind.h"
#include "base/logging.h"
#include "base/posix/eintr_wrapper.h"
#include "base/process/kill.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/single_thread_task_runner.h"
#include "chrome/browser/devtools/devtools_toggle_action.h"
#include "chrome/browser/devtools/devtools_window.h"
#include "chrome/browser/lifetime/application_lifetime.h"
#include "chrome/browser/lifetime/browser_shutdown.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/profiles/profile_manager.h"
#include "chrome/browser/resource_coordinator/lifecycle_unit_state.mojom.h"
#include "chrome/browser/resource_coordinator/tab_lifecycle_unit_external.h"
#include "chrome/browser/resource_coordinator/utils.h"
#include "chrome/browser/ui/browser_commands.h"
#include "chrome/browser/ui/browser_tabrestore.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface_iterator.h"
#include "chrome/browser/ui/exclusive_access/exclusive_access_manager.h"
#include "chrome/browser/ui/navigator/browser_navigator.h"
#include "chrome/browser/ui/navigator/browser_navigator_params.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/browser/ui/tabs/tab_enums.h"
#include "chrome/browser/ui/tabs/tab_muted_utils.h"
#include "components/favicon/content/content_favicon_driver.h"
#include "components/find_in_page/find_notification_details.h"
#include "components/find_in_page/find_types.h"
#include "components/sessions/content/session_tab_helper.h"
#include "components/sessions/core/serialized_navigation_entry.h"
#include "components/sessions/core/serialized_user_agent_override.h"
#include "components/tabs/public/tab_interface.h"
#include "components/zoom/page_zoom.h"
#include "components/zoom/zoom_controller.h"
#include "components/zoom/zoom_observer.h"
#include "content/public/browser/devtools_agent_host.h"
#include "content/public/browser/media_session.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/reload_type.h"
#include "content/public/browser/render_widget_host_view.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_contents_observer.h"
#include "mojo/public/cpp/bindings/receiver.h"
#include "services/media_session/public/cpp/media_image.h"
#include "services/media_session/public/cpp/media_image_manager.h"
#include "services/media_session/public/cpp/media_metadata.h"
#include "services/media_session/public/mojom/media_session.mojom.h"
#include "skia/ext/image_operations.h"
#include "third_party/blink/public/common/page/page_zoom.h"
#include "third_party/skia/include/core/SkBitmap.h"
#include "ui/base/page_transition_types.h"
#include "ui/base/window_open_disposition.h"
#include "ui/gfx/codec/png_codec.h"
#include "ui/gfx/image/image.h"
#include "ui/gfx/image/image_skia.h"
#include "ui/gfx/image/image_skia_rep.h"
#include "ui/native_theme/native_theme.h"
#include "url/url_constants.h"

namespace dashi {

namespace {

base::ScopedFD ConnectTo(const base::FilePath& path) {
  sockaddr_un address = {};
  address.sun_family = AF_UNIX;
  if (path.value().size() >= sizeof(address.sun_path)) {
    LOG(ERROR) << "dashi: the bridge's socket path is too long";
    return {};
  }
  base::span(address.sun_path)
      .first(path.value().size())
      .copy_from(base::span(path.value()));
  base::ScopedFD fd(
      socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC | SOCK_NONBLOCK, 0));
  if (!fd.is_valid() ||
      HANDLE_EINTR(connect(fd.get(), reinterpret_cast<sockaddr*>(&address),
                           sizeof(address))) != 0) {
    PLOG(ERROR) << "dashi: no shell at " << path;
    return {};
  }
  return fd;
}

// Why a tab's renderer is gone, for the shell's "page crashed"; empty while
// it runs. A tab discarded to save memory isn't crashed: it reloads when shown.
std::string CrashReason(content::WebContents* contents) {
  if (!contents->IsCrashed()) {
    return std::string();
  }
  switch (contents->GetCrashedStatus()) {
    case base::TERMINATION_STATUS_OOM:
      return "oom";
    case base::TERMINATION_STATUS_PROCESS_WAS_KILLED:
      return "killed";
    default:
      return "crashed";
  }
}

// Whether a tab sleeps to save memory or power: "discarded", "frozen", or
// empty while it runs.
std::string SleepOf(content::WebContents* contents) {
  // A tab added asleep (`go` with `asleep`) loads once it is shown.
  if (!contents->IsCrashed() && contents->GetController().NeedsReload() &&
      contents->GetVisibility() != content::Visibility::VISIBLE) {
    return "discarded";
  }
  auto* unit =
      resource_coordinator::TabLifecycleUnitExternal::FromWebContents(contents);
  if (!unit) {
    return contents->WasDiscarded() ? "discarded" : std::string();
  }
  switch (unit->GetTabState()) {
    case ::mojom::LifecycleUnitState::DISCARDED:
      return "discarded";
    case ::mojom::LifecycleUnitState::FROZEN:
      return "frozen";
    default:
      return std::string();
  }
}

// The artwork the shell's now-playing card draws: at least 48 px, about
// 128, and never sent larger than 128.
constexpr int kArtworkMinimum = 48;
constexpr int kArtworkSize = 128;

// The shell's name for each media session action it shows; others are left
// out.
std::optional<std::string> ActionName(
    media_session::mojom::MediaSessionAction action) {
  using Action = media_session::mojom::MediaSessionAction;
  switch (action) {
    case Action::kPlay:
      return "play";
    case Action::kPause:
      return "pause";
    case Action::kPreviousTrack:
      return "previousTrack";
    case Action::kNextTrack:
      return "nextTrack";
    case Action::kSeekBackward:
      return "seekBackward";
    case Action::kSeekForward:
      return "seekForward";
    case Action::kEnterPictureInPicture:
      return "enterPictureInPicture";
    default:
      return std::nullopt;
  }
}

}  // namespace

// What the bridge keeps per tab: its favicon, encoded once per image, a
// nudge to send the tabs as its page loads, and its media session, sent on
// its own when it changes (docs/bridge.md, "Now playing").
class DashiBridge::TabWatcher
    : public content::WebContentsObserver,
      public media_session::mojom::MediaSessionObserver,
      public zoom::ZoomObserver {
 public:
  TabWatcher(DashiBridge* bridge, content::WebContents* contents)
      : content::WebContentsObserver(contents), bridge_(bridge) {
    // Says what the session is at once, then each change.
    content::MediaSession::Get(contents)->AddObserver(
        media_receiver_.BindNewPipeAndPassRemote());
    zoom_ = zoom::ZoomController::FromWebContents(contents);
    if (zoom_) {
      zoom_->AddObserver(this);
    }
  }

  ~TabWatcher() override {
    if (zoom_) {
      zoom_->RemoveObserver(this);
    }
  }

  // zoom::ZoomObserver: the tab's `zoom`.
  void OnZoomControllerDestroyed(zoom::ZoomController* controller) override {
    controller->RemoveObserver(this);
    zoom_ = nullptr;
  }
  void OnZoomChanged(
      const zoom::ZoomController::ZoomChangedEventData& data) override {
    bridge_->ScheduleTabs();
  }

  // The favicon as a data: URL at the page's scale, or empty for none.
  const std::string& Favicon() {
    content::WebContents* contents = web_contents();
    auto* driver = contents ? favicon::ContentFaviconDriver::FromWebContents(
                                  contents)
                            : nullptr;
    if (!driver || !driver->FaviconIsValid()) {
      favicon_ = gfx::ImageSkia();
      favicon_url_.clear();
      return favicon_url_;
    }
    gfx::ImageSkia image = driver->GetFavicon().AsImageSkia();
    if (image.isNull()) {
      favicon_url_.clear();
    } else if (!image.BackedBySameObjectAs(favicon_)) {
      content::RenderWidgetHostView* view =
          contents->GetRenderWidgetHostView();
      const float scale = view ? view->GetDeviceScaleFactor() : 1.0f;
      std::optional<std::vector<uint8_t>> png =
          gfx::PNGCodec::EncodeBGRASkBitmap(
              image.GetRepresentation(scale).GetBitmap(),
              /*discard_transparency=*/false);
      favicon_url_ = png ? bridge::FaviconDataUrl(*png) : std::string();
    }
    favicon_ = image;
    return favicon_url_;
  }

  // content::WebContentsObserver:
  void LoadProgressChanged(double progress) override { bridge_->ScheduleTabs(); }
  void PrimaryMainFrameRenderProcessGone(
      base::TerminationStatus status) override {
    bridge_->ScheduleTabs();
  }
  // The shell's speaker: a tab starting or stopping sound, or (un)muted.
  void OnAudioStateChanged(bool audible) override { bridge_->ScheduleTabs(); }
  void DidUpdateAudioMutingState(bool muted) override {
    bridge_->ScheduleTabs();
  }
  // The tab's `security`: a certificate, mixed content, Safe Browsing.
  void DidChangeVisibleSecurityState() override { bridge_->ScheduleTabs(); }

  // media_session::mojom::MediaSessionObserver:
  void MediaSessionInfoChanged(
      media_session::mojom::MediaSessionInfoPtr info) override {
    using State = media_session::mojom::MediaSessionInfo::SessionState;
    using AudioVideo = media_session::mojom::MediaAudioVideoState;
    if (!info || info->state == State::kInactive) {
      media_.state = "none";
    } else {
      media_.state = info->playback_state ==
                             media_session::mojom::MediaPlaybackState::kPlaying
                         ? "playing"
                         : "paused";
    }
    media_.video = false;
    if (info && info->audio_video_states) {
      media_.video = std::ranges::any_of(
          *info->audio_video_states, [](AudioVideo state) {
            return state == AudioVideo::kVideoOnly ||
                   state == AudioVideo::kAudioVideo;
          });
    }
    media_.pip = info && info->picture_in_picture_state ==
                             media_session::mojom::MediaPictureInPictureState::
                                 kInPictureInPicture;
    ScheduleMedia();
  }
  void MediaSessionMetadataChanged(
      const std::optional<media_session::MediaMetadata>& metadata) override {
    media_.title = metadata ? base::UTF16ToUTF8(metadata->title) : "";
    media_.artist = metadata ? base::UTF16ToUTF8(metadata->artist) : "";
    media_.album = metadata ? base::UTF16ToUTF8(metadata->album) : "";
    ScheduleMedia();
  }
  void MediaSessionActionsChanged(
      const std::vector<media_session::mojom::MediaSessionAction>& actions)
      override {
    media_.actions.clear();
    for (auto action : actions) {
      if (std::optional<std::string> name = ActionName(action)) {
        media_.actions.push_back(std::move(*name));
      }
    }
    ScheduleMedia();
  }
  void MediaSessionImagesChanged(
      const base::flat_map<media_session::mojom::MediaSessionImageType,
                           std::vector<media_session::MediaImage>>& images)
      override {
    std::optional<media_session::MediaImage> image;
    auto artwork =
        images.find(media_session::mojom::MediaSessionImageType::kArtwork);
    if (artwork != images.end()) {
      image = media_session::MediaImageManager(kArtworkMinimum, kArtworkSize)
                  .SelectImage(artwork->second);
    }
    if (image && image->src == artwork_src_) {
      return;  // The same image: its download (or its artwork) stands.
    }
    // A newer image (or none) makes any download still on its way stale.
    ++artwork_request_;
    if (!image) {
      artwork_src_ = GURL();
      if (!media_.artwork.empty()) {
        media_.artwork.clear();
        ScheduleMedia();
      }
      return;
    }
    artwork_src_ = image->src;
    content::MediaSession* session =
        content::MediaSession::GetIfExists(web_contents());
    if (!session) {
      return;
    }
    session->GetMediaImageBitmap(
        *image, kArtworkMinimum, kArtworkSize,
        base::BindOnce(&TabWatcher::OnArtwork, weak_factory_.GetWeakPtr(),
                       artwork_request_));
  }
  void MediaSessionPositionChanged(
      const std::optional<media_session::MediaPosition>& position) override {}

 private:
  void OnArtwork(int request, const SkBitmap& bitmap) {
    if (request != artwork_request_) {
      return;
    }
    media_.artwork.clear();
    // The session's bitmap is RGBA; resizing and the PNG encoder take N32.
    SkBitmap n32;
    if (!bitmap.drawsNothing() &&
        n32.tryAllocPixels(bitmap.info().makeColorType(kN32_SkColorType)) &&
        bitmap.readPixels(n32.info(), n32.getPixels(), n32.rowBytes(), 0,
                          0)) {
      // Scaled to fit 128 px.
      const int side = std::max(n32.width(), n32.height());
      SkBitmap scaled = n32;
      if (side > kArtworkSize) {
        const double scale = static_cast<double>(kArtworkSize) / side;
        scaled = skia::ImageOperations::Resize(
            n32, skia::ImageOperations::RESIZE_GOOD,
            std::max(1, static_cast<int>(n32.width() * scale)),
            std::max(1, static_cast<int>(n32.height() * scale)));
      }
      std::optional<std::vector<uint8_t>> png =
          gfx::PNGCodec::EncodeBGRASkBitmap(scaled,
                                            /*discard_transparency=*/false);
      if (png) {
        media_.artwork = bridge::FaviconDataUrl(*png);
      }
    }
    ScheduleMedia();
  }

  // Coalesces a session's changes into one `media` message, sent only when
  // it says something new.
  void ScheduleMedia() {
    if (media_scheduled_) {
      return;
    }
    media_scheduled_ = true;
    base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE, base::BindOnce(&TabWatcher::SendMedia,
                                  weak_factory_.GetWeakPtr()));
  }
  void SendMedia() {
    media_scheduled_ = false;
    if (!web_contents()) {
      return;
    }
    media_.tab = DashiBridge::TabId(web_contents());
    std::string line = bridge::EncodeMedia(media_);
    if (line == sent_media_) {
      return;
    }
    sent_media_ = line;
    bridge_->Write(std::move(line));
  }

  raw_ptr<DashiBridge> bridge_;
  raw_ptr<zoom::ZoomController> zoom_ = nullptr;
  gfx::ImageSkia favicon_;
  std::string favicon_url_;
  bridge::Media media_;
  std::string sent_media_;
  bool media_scheduled_ = false;
  GURL artwork_src_;
  int artwork_request_ = 0;
  mojo::Receiver<media_session::mojom::MediaSessionObserver> media_receiver_{
      this};
  base::WeakPtrFactory<TabWatcher> weak_factory_{this};
};

DashiBridge::DashiBridge(const base::FilePath& socket)
    : fd_(ConnectTo(socket)) {
  if (!fd_.is_valid()) {
    return;
  }
  read_watch_ = base::FileDescriptorWatcher::WatchReadable(
      fd_.get(), base::BindRepeating(&DashiBridge::OnReadable,
                                     base::Unretained(this)));
  Write(bridge::EncodeHello());
  ui_ = std::make_unique<ShellUi>(this);
  site_ = std::make_unique<SiteControls>(this);
#if BUILDFLAG(ENABLE_PRINT_PREVIEW)
  printing_ = std::make_unique<Printing>(this);
#endif
  if (resource_coordinator::TabLifecycleUnitSource* lifecycles =
          resource_coordinator::GetTabLifecycleUnitSource()) {
    lifecycles_.Observe(lifecycles);
  }
  activations_.Observe(GlobalBrowserCollection::GetInstance());
  if (Profile* profile = ProfileManager::GetLastUsedProfileIfLoaded()) {
    library_ = std::make_unique<Library>(this, profile->GetOriginalProfile());
    bookmarks_ =
        std::make_unique<Bookmarks>(this, profile->GetOriginalProfile());
    reading_list_ =
        std::make_unique<ReadingList>(this, profile->GetOriginalProfile());
    extensions_ =
        std::make_unique<Extensions>(this, profile->GetOriginalProfile());
    languages_ =
        std::make_unique<Languages>(this, profile->GetOriginalProfile());
    library_profile_ = profile->GetOriginalProfile();
  }
  tracker_.Init();
  ScheduleTabs();
}

DashiBridge::~DashiBridge() {
  printing_.reset();
  site_.reset();
  languages_.reset();
  extensions_.reset();
  reading_list_.reset();
  bookmarks_.reset();
  library_.reset();
  ui_.reset();
}

// static
int32_t DashiBridge::TabId(content::WebContents* contents) {
  return sessions::SessionTabHelper::IdForTab(contents).id();
}

bool DashiBridge::connected() const {
  return fd_.is_valid();
}

void DashiBridge::WriteMessage(base::DictValue message) {
  Write(bridge::EncodeMessage(std::move(message)));
}

void DashiBridge::OnSplitTabChanged(const SplitTabChange& change) {
  if (change.type == SplitTabChange::Type::kAdded) {
    panes_.OnSplitAdded(change);
  }
}

void DashiBridge::OnBrowserActivated(BrowserWindowInterface* browser) {
  ScheduleTabs();
}

bool DashiBridge::IsMainWindow(content::WebContents* contents) const {
  tabs::TabInterface* tab = tabs::TabInterface::MaybeGetFromContents(contents);
  BrowserWindowInterface* browser =
      tab ? tab->GetBrowserWindowInterface() : nullptr;
  return !browser || panes_.RoleOf(browser) == Panes::Role::kMain;
}

bool DashiBridge::ShouldTrackBrowser(BrowserWindowInterface* browser) {
  return fd_.is_valid() &&
         browser->GetType() == BrowserWindowInterface::TYPE_NORMAL;
}

void DashiBridge::OnTabStripModelChanged(
    TabStripModel* tab_strip_model,
    const TabStripModelChange& change,
    const TabStripSelectionChange& selection) {
  if (change.type() == TabStripModelChange::kInserted) {
    ScheduleAdopt();
  }
  ScheduleTabs();
}

void DashiBridge::OnTabChangedAt(tabs::TabInterface* tab,
                                 TabChangeType change_type) {
  ScheduleTabs();
}

void DashiBridge::ScheduleTabs() {
  if (tabs_scheduled_ || !fd_.is_valid()) {
    return;
  }
  tabs_scheduled_ = true;
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE,
      base::BindOnce(&DashiBridge::SendTabs, weak_factory_.GetWeakPtr()));
}

void DashiBridge::OnFindResultAvailable(content::WebContents* web_contents) {
  auto* finder = find_in_page::FindTabHelper::FromWebContents(web_contents);
  if (!finder) {
    return;
  }
  const find_in_page::FindNotificationDetails& result = finder->find_result();
  Write(bridge::EncodeFindResult(
      sessions::SessionTabHelper::IdForTab(web_contents).id(),
      std::max(result.number_of_matches(), 0),
      std::max(result.active_match_ordinal(), 0), result.final_update()));
}

void DashiBridge::OnLifecycleUnitStateChanged(
    resource_coordinator::LifecycleUnit* lifecycle_unit,
    resource_coordinator::LifecycleUnitState last_state) {
  ScheduleTabs();
}

void DashiBridge::OnFindTabHelperDestroyed(
    find_in_page::FindTabHelper* helper) {
  finding_.RemoveObservation(helper);
}

DashiBridge::TabWatcher& DashiBridge::WatcherFor(
    content::WebContents* contents) {
  std::unique_ptr<TabWatcher>& watcher = watchers_[contents];
  if (!watcher) {
    watcher = std::make_unique<TabWatcher>(this, contents);
    if (ui_) {
      ui_->OnTabAdded(contents);
    }
  }
  return *watcher;
}

void DashiBridge::SendTabs() {
  tabs_scheduled_ = false;
  // Quitting closes the windows one by one; the shell keeps the last tabs
  // it was told, for its session, rather than an emptying list.
  if (browser_shutdown::IsTryingToQuit() ||
      browser_shutdown::HasShutdownStarted()) {
    return;
  }
  std::vector<bridge::Tab> tabs;
  std::vector<bridge::Window> windows;
  std::map<content::WebContents*, std::unique_ptr<TabWatcher>> seen;
  for (BrowserWindowInterface* browser : GetAllBrowserWindowInterfaces()) {
    if (!ShouldTrackBrowser(browser)) {
      continue;
    }
    windows.push_back(panes_.Describe(browser));
    // A pane's or a glance's one tab is shown in its own embed, never as
    // the page area's: only the main window's active tab is `active`.
    const bool main = panes_.RoleOf(browser) == Panes::Role::kMain;
    TabStripModel* model = browser->GetTabStripModel();
    for (int i = 0; i < model->count(); ++i) {
      content::WebContents* contents = model->GetWebContentsAt(i);
      bridge::Tab tab;
      tab.id = sessions::SessionTabHelper::IdForTab(contents).id();
      tab.window = browser->GetSessionID().id();
      tab.title = base::UTF16ToUTF8(contents->GetTitle());
      tab.url = contents->GetVisibleURL().spec();
      tab.loading = contents->IsLoading();
      tab.can_go_back = contents->GetController().CanGoBack();
      tab.can_go_forward = contents->GetController().CanGoForward();
      tab.active = main && i == model->active_index();
      tab.favicon = WatcherFor(contents).Favicon();
      tab.crashed = CrashReason(contents);
      // Chrome resets its progress once a load is done.
      tab.progress = tab.loading ? contents->GetLoadProgress() : 1.0;
      // The page's target, as CDP names it: kept for the tab's life.
      tab.target = content::DevToolsAgentHost::GetOrCreateFor(contents)->GetId();
      tab.audible = contents->IsCurrentlyAudible();
      tab.muted = contents->IsAudioMuted();
      if (auto* zoom = zoom::ZoomController::FromWebContents(contents)) {
        tab.zoom = zoom->GetZoomPercent();
      }
      tab.security = SiteControls::SecurityOf(contents);
      tab.sleep = SleepOf(contents);
      seen[contents] = std::move(watchers_[contents]);
      tabs.push_back(std::move(tab));
    }
  }
  // Tabs that are gone take their watchers with them.
  watchers_ = std::move(seen);
  Write(bridge::EncodeTabs(tabs, windows));
}

void DashiBridge::ScheduleAdopt() {
  if (adopt_scheduled_ || !fd_.is_valid()) {
    return;
  }
  adopt_scheduled_ = true;
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE,
      base::BindOnce(&DashiBridge::AdoptStrayTabs, weak_factory_.GetWeakPtr()));
}

void DashiBridge::AdoptStrayTabs() {
  adopt_scheduled_ = false;
  // The first normal window is the one the shell's page area shows.
  BrowserWindowInterface* home = nullptr;
  std::vector<BrowserWindowInterface*> strays;
  for (BrowserWindowInterface* browser : GetAllBrowserWindowInterfaces()) {
    // Pane and glance windows hold their tab on purpose.
    if (!ShouldTrackBrowser(browser) || browser->IsDeleteScheduled() ||
        panes_.RoleOf(browser) != Panes::Role::kMain) {
      continue;
    }
    if (!home) {
      home = browser;
    } else if (browser->GetProfile() == home->GetProfile()) {
      strays.push_back(browser);
    }
  }
  if (!home) {
    return;
  }
  TabStripModel* to = home->GetTabStripModel();
  for (BrowserWindowInterface* stray : strays) {
    TabStripModel* from = stray->GetTabStripModel();
    const int active = from->active_index();
    // Detaching the last tab closes the stray window.
    for (int moved = 0, count = from->count(); moved < count; ++moved) {
      const bool was_active = moved == active;
      std::unique_ptr<tabs::TabModel> tab = from->DetachTabAtForInsertion(0);
      to->InsertDetachedTabAt(
          to->count(), std::move(tab),
          was_active ? AddTabTypes::ADD_ACTIVE : AddTabTypes::ADD_NONE);
    }
  }
}

std::optional<DashiBridge::Found> DashiBridge::FindTab(int32_t id) {
  for (BrowserWindowInterface* browser : GetAllBrowserWindowInterfaces()) {
    if (!ShouldTrackBrowser(browser)) {
      continue;
    }
    TabStripModel* model = browser->GetTabStripModel();
    for (int i = 0; i < model->count(); ++i) {
      content::WebContents* contents = model->GetWebContentsAt(i);
      if (sessions::SessionTabHelper::IdForTab(contents).id() == id) {
        return Found{model, i, contents};
      }
    }
  }
  return std::nullopt;
}

void DashiBridge::Handle(const bridge::Command& command) {
  if (command.kind == bridge::CommandKind::kColorScheme) {
    // The shell's light or dark, for every page's `prefers-color-scheme`
    // and Chrome's own controls; it takes over from --force-dark-mode.
    ui::NativeTheme::SetPreferredColorSchemeOverride(
        command.dark ? ui::NativeTheme::PreferredColorScheme::kDark
                     : ui::NativeTheme::PreferredColorScheme::kLight);
    return;
  }
  if (command.kind == bridge::CommandKind::kAnswer) {
    if (ui_) {
      ui_->OnAnswer(command.answer);
    }
    return;
  }
  if (command.kind == bridge::CommandKind::kDownload ||
      command.kind == bridge::CommandKind::kHistory ||
      command.kind == bridge::CommandKind::kHistoryDelete ||
      command.kind == bridge::CommandKind::kHistoryClear ||
      command.kind == bridge::CommandKind::kHistoryImport ||
      command.kind == bridge::CommandKind::kClearData ||
      command.kind == bridge::CommandKind::kDownloadFolder ||
      command.kind == bridge::CommandKind::kDownloadAsk) {
    if (library_) {
      library_->Handle(command);
    }
    return;
  }
  if (command.kind == bridge::CommandKind::kSites ||
      command.kind == bridge::CommandKind::kForgetSite ||
      (command.kind == bridge::CommandKind::kSitePermission &&
       !command.tab)) {
    if (site_ && library_) {
      site_->HandleSites(command, library_profile_);
    }
    return;
  }
  if (command.kind == bridge::CommandKind::kLanguages ||
      command.kind == bridge::CommandKind::kSpellCheck) {
    if (languages_) {
      languages_->Handle(command);
    }
    return;
  }
  if (command.kind == bridge::CommandKind::kPrinters ||
      command.kind == bridge::CommandKind::kPrinterOptions) {
    if (printing_) {
      printing_->Handle(command);
    }
    return;
  }
  if (command.kind == bridge::CommandKind::kReadingListAdd ||
      command.kind == bridge::CommandKind::kReadingListRemove ||
      command.kind == bridge::CommandKind::kReadingListRead) {
    if (reading_list_) {
      reading_list_->Handle(command);
    }
    return;
  }
  if (command.kind == bridge::CommandKind::kBookmarkAdd ||
      command.kind == bridge::CommandKind::kBookmarkEdit ||
      command.kind == bridge::CommandKind::kBookmarkMove ||
      command.kind == bridge::CommandKind::kBookmarkRemove ||
      command.kind == bridge::CommandKind::kBookmarkImport) {
    if (bookmarks_) {
      bookmarks_->Handle(command);
    }
    return;
  }
  if (command.kind == bridge::CommandKind::kExtensionEnable ||
      command.kind == bridge::CommandKind::kExtensionRemove ||
      command.kind == bridge::CommandKind::kExtensionReload ||
      command.kind == bridge::CommandKind::kExtensionSiteAccess ||
      command.kind == bridge::CommandKind::kExtensionDeveloperMode ||
      command.kind == bridge::CommandKind::kExtensionLoadUnpacked ||
      command.kind == bridge::CommandKind::kExtensionInstallFile) {
    if (extensions_) {
      extensions_->Handle(command, nullptr);
    }
    return;
  }
  if (command.kind == bridge::CommandKind::kQuit) {
    // Chrome's own quit: its windows stay in the session it restores next
    // time. A signal instead would close them one by one, leaving nothing.
    chrome::AttemptExit();
    return;
  }
  std::optional<Found> found;
  if (command.tab) {
    found = FindTab(*command.tab);
    if (!found) {
      return;  // closed meanwhile
    }
  }
  switch (command.kind) {
    case bridge::CommandKind::kGo: {
      const auto transition = ui::PageTransitionFromInt(
          ui::PAGE_TRANSITION_TYPED | ui::PAGE_TRANSITION_FROM_ADDRESS_BAR);
      if (found) {
        content::NavigationController::LoadURLParams params(command.url);
        params.transition_type = transition;
        found->contents->GetController().LoadURLWithParams(params);
        return;
      }
      // In the main window, even when a pane has the keys.
      BrowserWindowInterface* browser = panes_.Home();
      if (!browser) {
        return;
      }
      if (command.background && command.asleep) {
        // As session restore adds a tab it doesn't show: it loads once shown.
        // No page state: Chrome makes one from the address, as for a tab
        // restored from another device.
        sessions::SerializedNavigationEntry navigation;
        navigation.set_index(0);
        navigation.set_virtual_url(command.url);
        navigation.set_original_request_url(command.url);
        navigation.set_transition_type(ui::PAGE_TRANSITION_AUTO_BOOKMARK);
        navigation.set_timestamp(base::Time::Now());
        chrome::AddRestoredTab(
            browser, base::span_from_ref(navigation),
            browser->GetTabStripModel()->count(), 0, std::string(),
            std::nullopt, /*select=*/false, /*pin=*/false, base::TimeTicks(),
            base::Time(), nullptr, sessions::SerializedUserAgentOverride(),
            {}, /*from_session_restore=*/false, std::nullopt);
        return;
      }
      NavigateParams params(browser, command.url, transition);
      params.disposition = command.background
                               ? WindowOpenDisposition::kNewBackgroundTab
                               : WindowOpenDisposition::kNewForegroundTab;
      Navigate(&params);
      return;
    }
    case bridge::CommandKind::kBack:
      if (found->contents->GetController().CanGoBack()) {
        found->contents->GetController().GoBack();
      }
      return;
    case bridge::CommandKind::kForward:
      if (found->contents->GetController().CanGoForward()) {
        found->contents->GetController().GoForward();
      }
      return;
    case bridge::CommandKind::kReload:
      found->contents->GetController().Reload(content::ReloadType::NORMAL,
                                              true);
      return;
    case bridge::CommandKind::kStop:
      found->contents->Stop();
      return;
    case bridge::CommandKind::kExitFullscreen:
      // What Esc does in the page: the shell's Esc, when the page doesn't
      // have the keyboard.
      if (auto* tab = tabs::TabInterface::MaybeGetFromContents(found->contents)) {
        if (auto* manager = ExclusiveAccessManager::From(
                tab->GetBrowserWindowInterface())) {
          manager->ExitExclusiveAccess();
        }
      }
      return;
    case bridge::CommandKind::kClose:
      // The main window's last tab stays, blank: closing it would close the
      // window the shell shows, and with it Chrome. A pane's or a glance's
      // window closes with its tab.
      if (found->model->count() == 1 && IsMainWindow(found->contents)) {
        found->contents->GetController().LoadURL(
            GURL(url::kAboutBlankURL), content::Referrer(),
            ui::PAGE_TRANSITION_AUTO_TOPLEVEL, std::string());
        return;
      }
    {
      // `found` points at the tab: let it go before the tab does.
      TabStripModel* model = found->model;
      const int index = found->index;
      found.reset();
      model->CloseWebContentsAt(index, TabCloseTypes::CLOSE_USER_GESTURE);
      return;
    }
    case bridge::CommandKind::kActivate:
      found->model->ActivateTabAt(found->index);
      return;
    case bridge::CommandKind::kMute:
      // As the speaker on Chrome's own tab does; the tabs go out again when
      // the muting changes (DidUpdateAudioMutingState).
      SetTabAudioMuted(found->contents, command.muted,
                       TabMutedReason::kAudioIndicator, std::string());
      return;
    case bridge::CommandKind::kMedia: {
      // As the person's own click on Chrome's media controls (kUI).
      content::MediaSession* session =
          content::MediaSession::Get(found->contents);
      using Suspend = content::MediaSession::SuspendType;
      if (command.media_action == "play") {
        session->Resume(Suspend::kUI);
      } else if (command.media_action == "pause") {
        session->Suspend(Suspend::kUI);
      } else if (command.media_action == "previousTrack") {
        session->PreviousTrack();
      } else if (command.media_action == "nextTrack") {
        session->NextTrack();
      }
      return;
    }
    case bridge::CommandKind::kZoom:
      // As Ctrl+plus, Ctrl+minus and Ctrl+0, or the zoom the shell picked;
      // Chrome keeps it for the site, and the tabs go out again.
      if (command.zoom == "in") {
        zoom::PageZoom::Zoom(found->contents, content::PAGE_ZOOM_IN);
      } else if (command.zoom == "out") {
        zoom::PageZoom::Zoom(found->contents, content::PAGE_ZOOM_OUT);
      } else if (command.zoom == "reset") {
        zoom::PageZoom::Zoom(found->contents, content::PAGE_ZOOM_RESET);
      } else if (auto* zoom =
                     zoom::ZoomController::FromWebContents(found->contents)) {
        zoom->SetZoomLevel(
            blink::ZoomFactorToZoomLevel(command.percent / 100.0));
      }
      return;
    case bridge::CommandKind::kSleep:
      // Chrome won't discard the tab it shows; the tabs say when it sleeps.
      if (auto* unit =
              resource_coordinator::TabLifecycleUnitExternal::FromWebContents(
                  found->contents)) {
        // Discarding frees the tab's WebContents: let go of it first.
        found.reset();
        unit->DiscardTab(
            ::mojom::LifecycleUnitDiscardReason::EXTERNAL);
      }
      return;
    case bridge::CommandKind::kDuplicate:
      if (auto* tab =
              tabs::TabInterface::MaybeGetFromContents(found->contents)) {
        BrowserWindowInterface* browser = tab->GetBrowserWindowInterface();
        if (chrome::CanDuplicateTabAt(browser, found->index)) {
          chrome::DuplicateTabAt(browser, found->index);
        }
      }
      return;
    case bridge::CommandKind::kGlance:
      // The shell's own, as an address typed is: no referrer.
      panes_.Glance(command.url);
      return;
    case bridge::CommandKind::kExtensionAction:
      // An extension's popup is its own page: shown in a Glance over the tab
      // (docs/bridge.md, "Extensions").
      if (extensions_) {
        if (std::optional<GURL> popup =
                extensions_->Handle(command, found->contents)) {
          panes_.Glance(*popup);
        }
      }
      return;
    case bridge::CommandKind::kDevTools:
      // Docked in the tab's own window, so it shows in that window's embed
      // (patch 0021 keeps it there); shown again if it is open.
      DevToolsWindow::OpenDevToolsWindow(
          found->contents, DevToolsToggleAction::Show(),
          DevToolsOpenedByAction::kMainMenuOrMainShortcut);
      return;
    case bridge::CommandKind::kPane:
      panes_.Pane(found->model, found->index);
      // A glance made a pane changes only its window's role: no tab strip
      // hears of it, so the shell is told here.
      ScheduleTabs();
      return;
    case bridge::CommandKind::kUnpane:
      panes_.Unpane(found->model, found->index, command.activate);
      return;
    case bridge::CommandKind::kSite:
    case bridge::CommandKind::kSitePermission:
    case bridge::CommandKind::kClearSite:
      if (site_) {
        site_->Handle(command, found->contents);
      }
      return;
    case bridge::CommandKind::kPrintPreview:
    case bridge::CommandKind::kPrint:
      if (printing_) {
        printing_->HandleTab(command, found->contents);
      }
      return;
    case bridge::CommandKind::kFind: {
      auto* finder =
          find_in_page::FindTabHelper::FromWebContents(found->contents);
      if (!finder) {
        return;
      }
      if (!finding_.IsObservingSource(finder)) {
        finding_.AddObservation(finder);
      }
      // The same text again goes to the next match, as Chrome's find bar.
      finder->StartFinding(command.text, command.forward,
                           command.case_sensitive, /*find_match=*/true);
      return;
    }
    case bridge::CommandKind::kStopFind:
      if (auto* finder =
              find_in_page::FindTabHelper::FromWebContents(found->contents)) {
        finder->StopFinding(command.activate
                                ? find_in_page::SelectionAction::kActivate
                                : find_in_page::SelectionAction::kKeep);
      }
      return;
    case bridge::CommandKind::kColorScheme:
    case bridge::CommandKind::kQuit:
    case bridge::CommandKind::kAnswer:
    case bridge::CommandKind::kHistoryImport:
    case bridge::CommandKind::kBookmarkAdd:
    case bridge::CommandKind::kBookmarkEdit:
    case bridge::CommandKind::kBookmarkMove:
    case bridge::CommandKind::kBookmarkRemove:
    case bridge::CommandKind::kBookmarkImport:
    case bridge::CommandKind::kExtensionEnable:
    case bridge::CommandKind::kExtensionRemove:
    case bridge::CommandKind::kExtensionReload:
    case bridge::CommandKind::kExtensionSiteAccess:
    case bridge::CommandKind::kExtensionDeveloperMode:
    case bridge::CommandKind::kExtensionLoadUnpacked:
    case bridge::CommandKind::kExtensionInstallFile:
    case bridge::CommandKind::kDownloadAsk:
    case bridge::CommandKind::kSites:
    case bridge::CommandKind::kForgetSite:
    case bridge::CommandKind::kLanguages:
    case bridge::CommandKind::kSpellCheck:
    case bridge::CommandKind::kPrinters:
    case bridge::CommandKind::kPrinterOptions:
      return;  // handled above
  }
}

void DashiBridge::OnReadable() {
  char chunk[4096];
  ssize_t got = HANDLE_EINTR(read(fd_.get(), chunk, sizeof(chunk)));
  if (got < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
    return;
  }
  if (got <= 0) {
    LOG(WARNING) << "dashi: the shell went away";
    Disconnect();
    return;
  }
  read_buffer_.append(chunk, static_cast<size_t>(got));
  size_t end;
  while ((end = read_buffer_.find('\n')) != std::string::npos) {
    std::string line = read_buffer_.substr(0, end);
    read_buffer_.erase(0, end + 1);
    if (std::optional<bridge::Command> command = bridge::ParseCommand(line)) {
      Handle(*command);
    } else {
      LOG(WARNING) << "dashi: a bridge line that isn't a command";
    }
    if (!fd_.is_valid()) {
      return;
    }
  }
  if (read_buffer_.size() > bridge::kMaxLine) {
    LOG(ERROR) << "dashi: the shell sent a line too long";
    Disconnect();
  }
}

void DashiBridge::Write(std::string bytes) {
  if (!fd_.is_valid()) {
    return;
  }
  write_buffer_.append(bytes);
  Flush();
}

void DashiBridge::Flush() {
  while (!write_buffer_.empty()) {
    ssize_t sent = HANDLE_EINTR(send(fd_.get(), write_buffer_.data(),
                                     write_buffer_.size(), MSG_NOSIGNAL));
    if (sent < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
      if (!write_watch_) {
        write_watch_ = base::FileDescriptorWatcher::WatchWritable(
            fd_.get(), base::BindRepeating(&DashiBridge::OnWritable,
                                           base::Unretained(this)));
      }
      return;
    }
    if (sent <= 0) {
      PLOG(WARNING) << "dashi: can't write to the shell";
      Disconnect();
      return;
    }
    write_buffer_.erase(0, static_cast<size_t>(sent));
  }
  write_watch_.reset();
}

void DashiBridge::OnWritable() {
  Flush();
}

void DashiBridge::Disconnect() {
  read_watch_.reset();
  write_watch_.reset();
  fd_.reset();
  read_buffer_.clear();
  write_buffer_.clear();
  // What the shell showed can't be answered any more.
  if (ui_) {
    ui_->DismissAll();
  }
}

}  // namespace dashi
