// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/host/dashi_keys.h"

#include "testing/gtest/include/gtest/gtest.h"
#include "ui/events/event_constants.h"
#include "ui/events/keycodes/dom/dom_code.h"
#include "ui/events/keycodes/dom/dom_key.h"
#include "ui/events/keycodes/keyboard_codes.h"

namespace ui {
namespace {

embed::Key HostKey(embed::KeyAction action,
                   const char* value,
                   uint32_t code = 0) {
  return embed::Key{action, code, /*modifiers=*/0, value};
}

TEST(DashiKeysTest, TypedCharacterTypesIt) {
  KeyEvent event = KeyEventFromHost(HostKey(embed::KeyAction::kDown, "A"),
                                    EF_SHIFT_DOWN, base::TimeTicks());
  EXPECT_EQ(event.type(), EventType::kKeyPressed);
  EXPECT_EQ(event.GetDomKey(), DomKey::FromCharacter('A'));
  EXPECT_EQ(event.code(), DomCode::US_A);
  EXPECT_EQ(event.key_code(), VKEY_A);
  EXPECT_EQ(event.GetCharacter(), u'A');
}

TEST(DashiKeysTest, NamedKeys) {
  KeyEvent enter = KeyEventFromHost(HostKey(embed::KeyAction::kDown, "Enter"),
                                    0, base::TimeTicks());
  EXPECT_EQ(enter.GetDomKey(), DomKey::ENTER);
  EXPECT_EQ(enter.key_code(), VKEY_RETURN);
  KeyEvent left = KeyEventFromHost(HostKey(embed::KeyAction::kUp, "ArrowLeft"),
                                   0, base::TimeTicks());
  EXPECT_EQ(left.type(), EventType::kKeyReleased);
  EXPECT_EQ(left.code(), DomCode::ARROW_LEFT);
  EXPECT_EQ(left.key_code(), VKEY_LEFT);
}

TEST(DashiKeysTest, ControlKeepsTheLetter) {
  KeyEvent copy = KeyEventFromHost(HostKey(embed::KeyAction::kDown, "c"),
                                   EF_CONTROL_DOWN, base::TimeTicks());
  EXPECT_EQ(copy.key_code(), VKEY_C);
  EXPECT_TRUE(copy.IsControlDown());
}

TEST(DashiKeysTest, EvdevCodeWinsOverTheLayoutGuess) {
  // KEY_Q (16) on a layout where it types "a" (AZERTY).
  KeyEvent event = KeyEventFromHost(HostKey(embed::KeyAction::kDown, "a", 16),
                                    0, base::TimeTicks());
  EXPECT_EQ(event.code(), DomCode::US_Q);
  EXPECT_EQ(event.GetDomKey(), DomKey::FromCharacter('a'));
}

TEST(DashiKeysTest, RepeatAndUnidentified) {
  KeyEvent event = KeyEventFromHost(
      HostKey(embed::KeyAction::kRepeat, "Unidentified"), 0, base::TimeTicks());
  EXPECT_TRUE(event.is_repeat());
  EXPECT_EQ(event.GetDomKey(), DomKey::UNIDENTIFIED);
  KeyEvent garbage = KeyEventFromHost(HostKey(embed::KeyAction::kDown, "ab"), 0,
                                      base::TimeTicks());
  EXPECT_EQ(garbage.GetDomKey(), DomKey::UNIDENTIFIED);
}

}  // namespace
}  // namespace ui
