// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/host/dashi_input_method.h"

#include <algorithm>

#include "base/strings/utf_string_conversions.h"
#include "ui/base/ime/composition_text.h"
#include "ui/base/ime/ime_text_span.h"
#include "ui/base/ime/text_input_client.h"
#include "ui/base/ime/text_input_type.h"
#include "ui/events/event.h"
#include "ui/gfx/range/range.h"
#include "ui/ozone/platform/dashi/common/embed_protocol.h"
#include "ui/ozone/platform/dashi/host/dashi_window.h"

namespace ui {

DashiInputMethod::DashiInputMethod(
    ImeKeyEventDispatcher* ime_key_event_dispatcher,
    DashiWindow* window)
    : InputMethodBase(ime_key_event_dispatcher), window_(window) {
  if (window_) {
    window_->SetInputMethod(this);
  }
}

DashiInputMethod::~DashiInputMethod() {
  if (window_) {
    window_->SetInputMethod(nullptr);
  }
}

ui::EventDispatchDetails DashiInputMethod::DispatchKeyEvent(
    ui::KeyEvent* event) {
  // As InputMethodMinimal: the key goes to the page, and a key press that
  // has a character the page didn't take types it.
  if (!GetTextInputClient()) {
    return DispatchKeyEventPostIME(event);
  }
  ui::EventDispatchDetails details = DispatchKeyEventPostIME(event);
  if (!event->stopped_propagation() && !details.dispatcher_destroyed &&
      event->type() == EventType::kKeyPressed && GetTextInputClient() &&
      event->GetCharacter()) {
    GetTextInputClient()->InsertChar(*event);
    event->StopPropagation();
  }
  return details;
}

void DashiInputMethod::Compose(const std::string& text, uint32_t cursor) {
  TextInputClient* client = GetTextInputClient();
  if (!client || IsTextInputTypeNone()) {
    return;
  }
  if (text.empty()) {
    if (client->HasCompositionText()) {
      client->ClearCompositionText();
    }
    return;
  }
  CompositionText composition;
  composition.text = base::UTF8ToUTF16(text);
  const uint32_t length = static_cast<uint32_t>(composition.text.size());
  composition.selection = gfx::Range(std::min(cursor, length));
  // Underlined, as Chrome draws a composition on Wayland.
  composition.ime_text_spans.emplace_back(
      ImeTextSpan::Type::kComposition, 0, length,
      ImeTextSpan::Thickness::kThin,
      ImeTextSpan::UnderlineStyle::kSolid, SK_ColorTRANSPARENT);
  client->SetCompositionText(composition);
}

void DashiInputMethod::Commit(const std::string& text) {
  TextInputClient* client = GetTextInputClient();
  if (!client || IsTextInputTypeNone()) {
    return;
  }
  client->InsertText(
      base::UTF8ToUTF16(text),
      TextInputClient::InsertTextCursorBehavior::kMoveCursorAfterText);
}

void DashiInputMethod::Update() {
  if (!window_) {
    return;
  }
  embed::TextInput text_input;
  TextInputClient* client = GetTextInputClient();
  const TextInputType type =
      client ? client->GetTextInputType() : TEXT_INPUT_TYPE_NONE;
  // A password takes no input method: what is typed there never reaches one.
  text_input.enabled =
      type != TEXT_INPUT_TYPE_NONE && type != TEXT_INPUT_TYPE_PASSWORD;
  if (text_input.enabled) {
    // The window fills its screen from the top left, so screen DIPs are
    // the window's logical pixels.
    const gfx::Rect caret = client->GetCaretBounds();
    text_input.x = caret.x();
    text_input.y = caret.y();
    text_input.width = caret.width();
    text_input.height = caret.height();
  }
  window_->SetTextInput(text_input);
}

void DashiInputMethod::OnTextInputTypeChanged(TextInputClient* client) {
  InputMethodBase::OnTextInputTypeChanged(client);
  if (IsTextInputClientFocused(client)) {
    Update();
  }
}

void DashiInputMethod::OnCaretBoundsChanged(const TextInputClient* client) {
  NotifyTextInputCaretBoundsChanged(client);
  if (IsTextInputClientFocused(client)) {
    Update();
  }
}

void DashiInputMethod::CancelComposition(const TextInputClient* client) {}

bool DashiInputMethod::IsCandidatePopupOpen() const {
  return false;
}

void DashiInputMethod::OnFocus() {
  InputMethodBase::OnFocus();
  Update();
}

void DashiInputMethod::OnBlur() {
  InputMethodBase::OnBlur();
  Update();
}

void DashiInputMethod::OnDidChangeFocusedClient(TextInputClient* focused_before,
                                                TextInputClient* focused) {
  Update();
}

}  // namespace ui
