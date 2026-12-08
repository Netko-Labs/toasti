// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_OZONE_PLATFORM_DASHI_H_
#define UI_OZONE_PLATFORM_DASHI_OZONE_PLATFORM_DASHI_H_

namespace ui {

class OzonePlatform;

// `--ozone-platform=dashi`: Chromium inside mirin Metal.
OzonePlatform* CreateOzonePlatformDashi();

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_OZONE_PLATFORM_DASHI_H_
