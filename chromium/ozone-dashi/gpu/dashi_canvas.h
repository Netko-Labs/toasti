// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_GPU_DASHI_CANVAS_H_
#define UI_OZONE_PLATFORM_DASHI_GPU_DASHI_CANVAS_H_

#include <memory>

#include "ui/gfx/native_ui_types.h"

namespace ui {
class DashiBufferManagerGpu;
class SurfaceOzoneCanvas;

// Software compositing, with the same frame acknowledgements as GBM.
std::unique_ptr<SurfaceOzoneCanvas> CreateDashiCanvas(
    gfx::AcceleratedWidget widget,
    DashiBufferManagerGpu* manager);
}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_GPU_DASHI_CANVAS_H_
