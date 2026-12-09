// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_HOST_DASHI_KEYS_H_
#define UI_OZONE_PLATFORM_DASHI_HOST_DASHI_KEYS_H_

#include "base/time/time.h"
#include "ui/events/event.h"
#include "ui/ozone/platform/dashi/common/embed_protocol.h"

namespace ui {

// The KeyEvent for a key the Metal host sent. The host's key value is the W3C
// one (the typed character, or a name such as "Enter"), so it is the event's
// DomKey as is. The physical key is the evdev code when the host knows it, and
// otherwise the key that types the value on a US layout. `flags` are the
// event flags of the message's modifiers.
KeyEvent KeyEventFromHost(const embed::Key& key,
                          int flags,
                          base::TimeTicks time);

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_HOST_DASHI_KEYS_H_
