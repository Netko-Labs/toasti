// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_HOST_DASHI_BUFFER_H_
#define UI_OZONE_PLATFORM_DASHI_HOST_DASHI_BUFFER_H_

#include <cstdint>

#include "base/files/scoped_file.h"
#include "ui/gfx/geometry/size.h"

namespace ui {

// A buffer viz draws into: one plane of a dmabuf or shared memory, as the GPU process
// registered it.
struct DashiBuffer {
  uint32_t id = 0;
  base::ScopedFD fd;
  gfx::Size size;
  uint32_t stride = 0;
  uint32_t offset = 0;
  uint64_t modifier = 0;
  uint32_t fourcc = 0;
};

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_HOST_DASHI_BUFFER_H_
