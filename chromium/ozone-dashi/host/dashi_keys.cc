// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/host/dashi_keys.h"

#include "ui/events/event_constants.h"
#include "ui/events/keycodes/dom/dom_code.h"
#include "ui/events/keycodes/dom/dom_key.h"
#include "ui/events/keycodes/dom/keycode_converter.h"
#include "ui/events/keycodes/keyboard_code_conversion.h"
#include "ui/events/types/event_type.h"

namespace ui {

KeyEvent KeyEventFromHost(const embed::Key& key,
                          int flags,
                          base::TimeTicks time) {
  DomKey dom_key = KeycodeConverter::KeyStringToDomKey(key.key);
  if (dom_key == DomKey::NONE) {
    dom_key = DomKey::UNIDENTIFIED;
  }
  DomCode dom_code =
      key.code != 0
          ? KeycodeConverter::EvdevCodeToDomCode(static_cast<int>(key.code))
          : UsLayoutDomKeyToDomCode(dom_key);
  KeyboardCode key_code = dom_code != DomCode::NONE
                              ? DomCodeToUsLayoutKeyboardCode(dom_code)
                              : NonPrintableDomKeyToKeyboardCode(dom_key);
  if (key.action == embed::KeyAction::kRepeat) {
    flags |= EF_IS_REPEAT;
  }
  return KeyEvent(key.action == embed::KeyAction::kUp ? EventType::kKeyReleased
                                                      : EventType::kKeyPressed,
                  key_code, dom_code, flags, dom_key, time);
}

}  // namespace ui
