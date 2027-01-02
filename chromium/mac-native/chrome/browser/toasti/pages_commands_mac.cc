// Copyright 2026 Netko Labs. MIT license.
#include <string>
#include <utility>

#include "base/task/single_thread_task_runner.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/toasti/devtools_mac.h"
#include "chrome/browser/toasti/extension_popup_mac.h"
#include "chrome/browser/toasti/library_mac.h"
#include "chrome/browser/toasti/pages_mac.h"
#include "chrome/browser/toasti/tab_mac.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/web_contents.h"
#include "ui/base/page_transition_types.h"
#include "ui/native_theme/native_theme.h"

namespace toasti {

void Pages::Command(const base::DictValue& data) {
  const auto& op = *data.FindString("type");
  if (op == "quit")
    return Shutdown();
  if (op == "answer") {
    if (!AnswerFiles(data) && !AnswerExtensions(data) && !AnswerPasskey(data) &&
        !AnswerMenu(data))
      Answer(data);
    return;
  }
  if (op == "extensionAction")
    return ClickExtension(data);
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
  if (op == "configure")
    return Configure(data);
  if (op == "place")
    return Place(data);
  if (op == "input")
    return Input(data);
  if (op == "popupClose")
    return ClosePopup();
  if (op == "go")
    return Go(data);
  Navigate(data);
}

void Pages::Configure(const base::DictValue& data) {
  int width = data.FindInt("width").value_or(0);
  int height = data.FindInt("height").value_or(0);
  double scale = data.FindDouble("scale").value_or(0);
  if (width <= 0 || height <= 0 || width > 16384 || height > 16384 ||
      !(scale >= 0.5 && scale <= 8))
    return;
  size_ = gfx::Size(width, height);
  scale_ = scale;
  Layout(active_);
  if (popup_)
    popup_->Layout(size_, scale_);
}

void Pages::Place(const base::DictValue& data) {
  constexpr int kFarthest = 1 << 20;
  constexpr gfx::Rect kDesktop(-kFarthest, -kFarthest, 2 * kFarthest,
                               2 * kFarthest);
  const auto x = data.FindInt("x");
  const auto y = data.FindInt("y");
  if (!x || !y || !kDesktop.Contains(*x, *y))
    return;
  const gfx::Point origin(*x, *y);
  if (data.FindBool("popup").value_or(false)) {
    if (popup_)
      popup_->Place(origin);
    return;
  }
  origin_ = origin;
  Layout(active_);
}

void Pages::Input(const base::DictValue& data) {
  const auto* input = data.FindDict("event");
  if (!input || data.FindInt("tab") != active_)
    return;
  if (data.FindBool("popup").value_or(false)) {
    if (popup_)
      content::toasti::Input(popup_->page(), *input);
    return;
  }
  auto* page = Get(active_);
  if (!page)
    return;
  const auto* method = input->FindString("method");
  if (method && *method == "focus")
    focused_ = input->FindBool("enabled").value_or(false);
  content::toasti::Input(page, *input);
}

void Pages::Go(const base::DictValue& data) {
  const auto* url = data.FindString("url");
  if (!url)
    return;
  GURL target(*url);
  if (!target.is_valid() || !ExtensionWindow::CanOpen(target))
    return;
  auto* page = data.contains("tab")
                   ? Get(data.FindInt("tab").value_or(0))
                   : Create(data.FindBool("background").value_or(false));
  // The developer tools stay: the address opens beside them.
  if (page && DevTools::InspectedBy(page))
    page = Create(/*background=*/false);
  if (page)
    page->GetController().LoadURL(target, content::Referrer(),
                                  ui::PAGE_TRANSITION_TYPED, {});
}

void Pages::Navigate(const base::DictValue& data) {
  const auto& op = *data.FindString("type");
  const int id = data.FindInt("tab").value_or(0);
  auto* page = Get(id);
  if (!page)
    return;
  auto& nav = page->GetController();
  // From the developer tools, the page they are for, as in Chrome.
  auto* inspected = DevTools::InspectedBy(page);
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
    (inspected ? inspected->GetController() : nav)
        .Reload(content::ReloadType::NORMAL, true);
  else if (op == "stop")
    page->Stop();
  else if (op == "mute")
    page->SetAudioMuted(data.FindBool("muted").value_or(false));
  else if (op == "devtools")
    ToggleDevTools(id);
}

void Pages::ToggleDevTools(int id) {
  auto* page = Get(id);
  if (DevTools::InspectedBy(page))
    Close(id);
  else
    DevTools::Open(this, page, /*is_at_elements=*/false);
}

void Pages::ClickExtension(const base::DictValue& data) {
  const int id = data.FindInt("tab").value_or(0);
  if (!Get(id))
    return;
  Activate(id);
  ClosePopup();
  const auto url = library_->ClickExtension(data, Get(id));
  if (!url)
    return;
  // It asks to close from inside its own page's callbacks.
  auto close = base::BindRepeating(
      [](base::WeakPtr<Pages> self) {
        base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
            FROM_HERE, base::BindOnce(&Pages::ClosePopup, self));
      },
      weak_.GetWeakPtr());
  popup_ = std::make_unique<ExtensionPopup>(
      profile_, *url, *data.FindString("id"), this, std::move(close));
  popup_->Layout(size_, scale_);
}
}  // namespace toasti
