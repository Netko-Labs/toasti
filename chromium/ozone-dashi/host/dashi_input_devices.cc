// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/host/dashi_input_devices.h"

#include "ui/events/devices/device_data_manager.h"
#include "ui/events/devices/device_hotplug_event_observer.h"
#include "ui/events/devices/input_device.h"
#include "ui/events/devices/keyboard_device.h"

namespace ui {

namespace {

// The host's devices aren't told apart: one of each.
constexpr int kPointerId = 1;
constexpr int kKeyboardId = 2;

}  // namespace

void AnnounceDashiInputDevices() {
  DeviceDataManager::CreateInstance();
  DeviceHotplugEventObserver* observer = DeviceDataManager::GetInstance();
  observer->OnMouseDevicesUpdated(
      {InputDevice(kPointerId, INPUT_DEVICE_UNKNOWN, "dashi pointer")});
  observer->OnKeyboardDevicesUpdated(
      {KeyboardDevice(kKeyboardId, INPUT_DEVICE_UNKNOWN, "dashi keyboard")});
  observer->OnTouchscreenDevicesUpdated({});
  observer->OnDeviceListsComplete();
}

}  // namespace ui
