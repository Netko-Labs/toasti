// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_HOST_DASHI_INPUT_METHOD_H_
#define UI_OZONE_PLATFORM_DASHI_HOST_DASHI_INPUT_METHOD_H_

#include <cstdint>
#include <string>

#include "base/memory/raw_ptr.h"
#include "ui/base/ime/input_method_base.h"

namespace ui {

class DashiWindow;

// The window's input method: the Metal host's. Typed keys insert their
// characters, as InputMethodMinimal does. The host's input method (dead
// keys, compose, an IME through text-input-v3) composes through the embed
// protocol: its composition is shown in the page, underlined, and its text
// typed in its place. The host is told when the focused field takes text
// and where its caret is, so its candidates sit under it.
class DashiInputMethod : public InputMethodBase {
 public:
  DashiInputMethod(ImeKeyEventDispatcher* ime_key_event_dispatcher,
                   DashiWindow* window);
  DashiInputMethod(const DashiInputMethod&) = delete;
  DashiInputMethod& operator=(const DashiInputMethod&) = delete;
  ~DashiInputMethod() override;

  // The host's composition, `cursor` UTF-16 units into it; empty ends it.
  void Compose(const std::string& text, uint32_t cursor);
  // Text the host's input method typed, in the composition's place.
  void Commit(const std::string& text);
  // Tells the window what the focused client takes now.
  void Update();
  // The window goes first.
  void OnWindowGone() { window_ = nullptr; }

  // InputMethod:
  ui::EventDispatchDetails DispatchKeyEvent(ui::KeyEvent* event) override;
  void OnTextInputTypeChanged(TextInputClient* client) override;
  void OnCaretBoundsChanged(const TextInputClient* client) override;
  void CancelComposition(const TextInputClient* client) override;
  bool IsCandidatePopupOpen() const override;
  void OnFocus() override;
  void OnBlur() override;

 private:
  // InputMethodBase:
  void OnDidChangeFocusedClient(TextInputClient* focused_before,
                                TextInputClient* focused) override;

  raw_ptr<DashiWindow> window_;
};

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_HOST_DASHI_INPUT_METHOD_H_
