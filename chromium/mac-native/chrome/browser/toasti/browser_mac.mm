// Copyright 2026 Netko Labs. MIT license.
// conventions: >300 lines — one embedder over one channel; split when next touched
#include "chrome/browser/toasti/browser_mac.h"
#import <AppKit/AppKit.h>
#include <map>
#include "base/base64.h"
#include "base/command_line.h"
#include "base/no_destructor.h"
#include "base/strings/utf_string_conversions.h"
#include "chrome/browser/favicon/favicon_utils.h"
#include "chrome/browser/history/history_tab_helper.h"
#include "chrome/browser/profiles/keep_alive/profile_keep_alive_types.h"
#include "chrome/browser/profiles/keep_alive/scoped_profile_keep_alive.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/toasti/channel_mac.h"
#include "chrome/browser/toasti/dialogs_mac.h"
#include "chrome/browser/toasti/files_mac.h"
#include "chrome/browser/toasti/library_mac.h"
#include "chrome/common/chrome_switches.h"
#include "content/public/browser/favicon_status.h"
#include "content/public/browser/file_select_listener.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/navigation_entry.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/page_navigator.h"
#include "content/public/browser/render_widget_host_view.h"
#include "content/public/browser/toasti_mac.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_contents_delegate.h"
#include "content/public/browser/web_contents_observer.h"
#include "ui/base/page_transition_types.h"
#include "ui/base/window_open_disposition.h"
#include "ui/gfx/codec/png_codec.h"
#include "ui/gfx/image/image_skia.h"
#include "ui/gfx/image/image_skia_rep.h"
#include "ui/native_theme/native_theme.h"

namespace toasti {
namespace {
using Contents = content::WebContents;

class Tab final : public content::WebContentsObserver {
 public:
  Tab(std::unique_ptr<Contents> page,
      base::RepeatingClosure update,
      base::RepeatingClosure layout);
  ~Tab() override;

  void TitleWasSet(content::NavigationEntry*) override;
  void DidStopLoading() override;
  void OnAudioStateChanged(bool) override;
  void PrimaryMainFrameRenderProcessGone(base::TerminationStatus) override;
  void RenderViewReady() override;
  void PrimaryPageChanged(content::Page&) override;
  void DidFinishNavigation(content::NavigationHandle* nav) override;

  base::DictValue State(int id, bool active) {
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

 private:
  // Chromium selects and decodes the 16 DIP favicon. Send its Retina
  // representation, with transparency, or explicitly clear the old icon.
  static std::string EncodeFavicon(const gfx::ImageSkia& image) {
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

  gfx::ImageSkia sent_favicon_;
  std::unique_ptr<Contents> owner_;
  base::RepeatingClosure update_;
  base::RepeatingClosure layout_;
};

Tab::Tab(std::unique_ptr<Contents> page,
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

class Browser final : public Channel,
                      public Dialogs,
                      public Files,
                      public content::WebContentsDelegate,
                      public content::toasti::LayerClient {
 public:
  explicit Browser(Profile* profile);
  ~Browser() override;

  void ClosePages() override;

  void NavigationStateChanged(Contents*, content::InvalidateTypes) override;

  void CloseContents(Contents* page) override;

  Contents* OpenURLFromTab(
      Contents* source,
      const content::OpenURLParams& params,
      base::OnceCallback<void(content::NavigationHandle&)> callback) override;

  Contents* AddNewContents(Contents*,
                           std::unique_ptr<Contents> page,
                           const GURL&,
                           WindowOpenDisposition disposition,
                           const blink::mojom::WindowFeatures&,
                           bool user_gesture,
                           bool* blocked) override;

  content::JavaScriptDialogManager* GetJavaScriptDialogManager(
      Contents*) override;

  void RunFileChooser(content::RenderFrameHost* frame,
                      scoped_refptr<content::FileSelectListener> listener,
                      const blink::mojom::FileChooserParams& params) override {
    Choose(frame, std::move(listener), params);
  }

  int NextRequest() override { return NextId(); }
  int ActiveTab() override { return active_; }
  void Request(base::DictValue message) override { Send(message); }

  void Notify(Contents* page, base::DictValue message) override;

  bool Present(content::RenderWidgetHostView* widget,
               uint32_t context,
               gfx::Size pixels,
               float scale) override;

 private:
  int Id(Contents* page) {
    for (auto& [id, tab] : tabs_) {
      if (tab->web_contents() == page)
        return id;
    }
    return 0;
  }

  Contents* Get(int id) {
    auto it = tabs_.find(id);
    return it == tabs_.end() ? nullptr : it->second->web_contents();
  }

  void Layout(int id) {
    auto* page = Get(id);
    if (!page || id != active_)
      return;
    page->Resize(gfx::Rect(size_));
    if (auto* widget = page->GetRenderWidgetHostView()) {
      content::toasti::Layout(widget, size_, scale_, focused_);
    }
  }

  void Activate(int id) {
    if (id == active_ || !Get(id))
      return;
    if (auto* old = Get(active_))
      old->WasHidden();
    active_ = id;
    context_ = 0;
    Send(base::DictValue().Set("type", "clear").Set("tab", active_));
    Layout(id);
    Get(id)->UpdateWebContentsVisibility(content::Visibility::VISIBLE);
    Changed();
  }

  Contents* Adopt(std::unique_ptr<Contents> page, bool background) {
    int id = ++next_;
    auto* ptr = page.get();
    tabs_[id] = std::make_unique<Tab>(
        std::move(page),
        base::BindRepeating(&Browser::Changed, weak_.GetWeakPtr()),
        base::BindRepeating(&Browser::Layout, weak_.GetWeakPtr(), id));
    ptr->SetDelegate(this);
    if (background && active_)
      ptr->WasHidden();
    else
      Activate(id);
    Changed();
    return ptr;
  }

  Contents* Create(bool background) {
    Contents::CreateParams params(profile_);
    params.initially_hidden = true;
    return Adopt(Contents::Create(params), background);
  }

  void Close(int id) {
    if (!Get(id))
      return;
    CancelDialogs(Get(id), true);
    CancelFiles(id);
    tabs_.erase(id);
    if (active_ == id) {
      active_ = 0;
      if (!tabs_.empty())
        Activate(tabs_.rbegin()->first);
      else
        Send(base::DictValue().Set("type", "clear").Set("tab", 0));
    }
    Changed();
  }

  void Changed() {
    if (pending_)
      return;
    pending_ = true;
    base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE, base::BindOnce(&Browser::Publish, weak_.GetWeakPtr()));
  }

  void Publish() {
    pending_ = false;
    base::ListValue list;
    for (auto& [id, tab] : tabs_)
      list.Append(tab->State(id, id == active_));
    Send(base::DictValue().Set("type", "tabs").Set("tabs", std::move(list)));
  }

  void Command(const base::DictValue& data) override;

  raw_ptr<Profile> profile_;
  ScopedProfileKeepAlive keep_alive_;
  std::map<int, std::unique_ptr<Tab>> tabs_;
  gfx::Size size_{800, 600};
  float scale_ = 1;
  uint32_t context_ = 0;
  gfx::Size pixels_;
  bool focused_ = false;
  bool pending_ = false;
  int next_ = 0;
  int active_ = 0;
  std::unique_ptr<Library> library_;
  base::WeakPtrFactory<Browser> weak_{this};
};

Browser::Browser(Profile* profile)
    : profile_(profile),
      keep_alive_(profile, ProfileKeepAliveOrigin::kAppWindow) {
  content::toasti::SetClient(this);
  StartReading();
  library_ = std::make_unique<Library>(this, profile);
}

Browser::~Browser() {
  ClosePages();
}

void Browser::ClosePages() {
  content::toasti::SetClient(nullptr);
  weak_.InvalidateWeakPtrs();
  CancelFiles(0);
  tabs_.clear();
}

void Browser::NavigationStateChanged(Contents*, content::InvalidateTypes) {
  Changed();
}

void Browser::CloseContents(Contents* page) {
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE, base::BindOnce(&Browser::Close, weak_.GetWeakPtr(), Id(page)));
}

Contents* Browser::OpenURLFromTab(
    Contents* source,
    const content::OpenURLParams& params,
    base::OnceCallback<void(content::NavigationHandle&)> callback) {
  if (!params.url.SchemeIsHTTPOrHTTPS() && !params.url.IsAboutBlank())
    return nullptr;
  auto* target = source;
  if (params.disposition != WindowOpenDisposition::kCurrentTab) {
    if (params.disposition != WindowOpenDisposition::kNewBackgroundTab &&
        params.disposition != WindowOpenDisposition::kNewForegroundTab &&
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

Contents* Browser::AddNewContents(Contents*,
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
  return Adopt(std::move(page),
               disposition == WindowOpenDisposition::kNewBackgroundTab);
}

content::JavaScriptDialogManager* Browser::GetJavaScriptDialogManager(
    Contents*) {
  return this;
}

void Browser::Notify(Contents* page, base::DictValue message) {
  message.Set("tab", Id(page));
  message.Set("title",
              page->GetLastCommittedURL().DeprecatedGetOriginAsURL().spec());
  Send(message);
}

bool Browser::Present(content::RenderWidgetHostView* widget,
                      uint32_t context,
                      gfx::Size pixels,
                      float scale) {
  auto* page = Get(active_);
  if (!page || page->GetRenderWidgetHostView() != widget)
    return false;
  if (!context || pixels.IsEmpty()) {
    if (context_) {
      context_ = 0;
      Send(base::DictValue().Set("type", "clear").Set("tab", active_));
    }
    return false;
  }
  if (context != context_ || pixels != pixels_) {
    context_ = context;
    pixels_ = pixels;
    Send(base::DictValue()
             .Set("type", "layer")
             .Set("tab", active_)
             .Set("context", static_cast<double>(context))
             .Set("width", pixels.width())
             .Set("height", pixels.height())
             .Set("scale", scale));
  }
  return true;
}

void Browser::Command(const base::DictValue& data) {
  const auto& op = *data.FindString("type");
  if (op == "quit")
    return Shutdown();
  if (op == "answer") {
    if (!AnswerFiles(data))
      Answer(data);
    return;
  }
  if (library_->Handle(data))
    return;
  if (op == "colorScheme") {
    const auto* scheme = data.FindString("scheme");
    ui::NativeTheme::SetPreferredColorSchemeOverride(
        scheme && *scheme == "dark"
            ? ui::NativeTheme::PreferredColorScheme::kDark
            : ui::NativeTheme::PreferredColorScheme::kLight);
    return;
  }
  if (op == "configure") {
    int width = data.FindInt("width").value_or(0);
    int height = data.FindInt("height").value_or(0);
    double scale = data.FindDouble("scale").value_or(0);
    if (width <= 0 || height <= 0 || width > 16384 || height > 16384 ||
        !(scale >= 0.5 && scale <= 8))
      return;
    size_ = gfx::Size(width, height);
    scale_ = scale;
    Layout(active_);
    return;
  }
  if (op == "input") {
    auto* page = Get(active_);
    auto* input = data.FindDict("event");
    if (!page || !input || data.FindInt("tab") != active_)
      return;
    const auto* method = input->FindString("method");
    if (method && *method == "focus")
      focused_ = input->FindBool("enabled").value_or(false);
    content::toasti::Input(page, *input);
    return;
  }
  int id = data.FindInt("tab").value_or(0);
  auto* page = Get(id);
  if (op == "go") {
    const auto* url = data.FindString("url");
    if (!url)
      return;
    GURL target(*url);
    if (!target.is_valid() || !(target.SchemeIsHTTPOrHTTPS() ||
                                target.SchemeIsFile() || target.IsAboutBlank()))
      return;
    if (!data.contains("tab"))
      page = Create(data.FindBool("background").value_or(false));
    if (page)
      page->GetController().LoadURL(target, content::Referrer(),
                                    ui::PAGE_TRANSITION_TYPED, {});
    return;
  }
  if (!page)
    return;
  auto& nav = page->GetController();
  if (op == "close" && tabs_.size() == 1) {
    nav.LoadURL(GURL("about:blank#toasti-newtab"), content::Referrer(),
                ui::PAGE_TRANSITION_TYPED, {});
  } else if (op == "close")
    Close(id);
  else if (op == "activate")
    Activate(id);
  else if (op == "back" && nav.CanGoBack())
    nav.GoBack();
  else if (op == "forward" && nav.CanGoForward())
    nav.GoForward();
  else if (op == "reload")
    nav.Reload(content::ReloadType::NORMAL, true);
  else if (op == "stop")
    page->Stop();
  else if (op == "mute")
    page->SetAudioMuted(data.FindBool("muted").value_or(false));
}

inline std::unique_ptr<Browser>& Instance() {
  static base::NoDestructor<std::unique_ptr<Browser>> browser;
  return *browser;
}

}  // namespace

void Start(Profile* profile) {
  const auto* command = base::CommandLine::ForCurrentProcess();
  if (command->HasSwitch("toasti-web-contents") &&
      command->HasSwitch(switches::kNoStartupWindow) && Channel::Valid(3) &&
      Channel::Valid(4)) {
    [NSApp setActivationPolicy:NSApplicationActivationPolicyProhibited];
    Instance() = std::make_unique<Browser>(profile);
  }
}

void Stop() {
  Instance().reset();
}
}  // namespace toasti
