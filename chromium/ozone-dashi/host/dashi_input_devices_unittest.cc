// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/host/dashi_input_devices.h"

#include "testing/gtest/include/gtest/gtest.h"
#include "ui/base/pointer/pointer_device.h"
#include "ui/events/devices/device_data_manager.h"

namespace ui {

// Pages see a mouse that hovers and a keyboard, as in any desktop browser
// (`(pointer: fine)` and `(hover: hover)`), not a computer with no pointer.
TEST(DashiInputDevicesTest, PagesSeeAFinePointerThatHovers) {
  AnnounceDashiInputDevices();
  DeviceDataManager* devices = DeviceDataManager::GetInstance();
  EXPECT_EQ(devices->GetMouseDevices().size(), 1u);
  EXPECT_EQ(devices->GetKeyboardDevices().size(), 1u);
  EXPECT_TRUE(devices->GetTouchscreenDevices().empty());
  EXPECT_TRUE(devices->AreDeviceListsComplete());

  const auto [pointers, hovers] = GetAvailablePointerAndHoverTypes();
  EXPECT_TRUE(pointers & POINTER_TYPE_FINE);
  EXPECT_TRUE(hovers & HOVER_TYPE_HOVER);
  EXPECT_EQ(GetPrimaryPointerType(), POINTER_TYPE_FINE);
  EXPECT_EQ(GetPrimaryHoverType(), HOVER_TYPE_HOVER);
}

}  // namespace ui
