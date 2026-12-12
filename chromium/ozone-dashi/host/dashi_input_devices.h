// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_HOST_DASHI_INPUT_DEVICES_H_
#define UI_OZONE_PLATFORM_DASHI_HOST_DASHI_INPUT_DEVICES_H_

namespace ui {

// Tells Chrome (DeviceDataManager) the input devices a page has: the host's
// window takes a mouse (or touchpad) and a keyboard, always. Chrome learns
// them from the platform (Wayland's WaylandConnection::UpdateInputDevices);
// without them, pages saw a computer with no pointer at all, `(pointer:
// fine)` and `(hover: hover)` false, which no desktop browser reports, and
// YouTube's bot check stopped videos after about a minute ("Something went
// wrong"). Creates DeviceDataManager if it isn't yet.
void AnnounceDashiInputDevices();

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_HOST_DASHI_INPUT_DEVICES_H_
