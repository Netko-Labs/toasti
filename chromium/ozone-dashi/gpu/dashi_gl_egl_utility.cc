// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/gpu/dashi_gl_egl_utility.h"

#include <algorithm>

#include "third_party/angle/include/EGL/eglext.h"
#include "third_party/angle/include/EGL/eglext_angle.h"

namespace ui {

DashiGLEGLUtility::DashiGLEGLUtility() = default;

DashiGLEGLUtility::~DashiGLEGLUtility() = default;

void DashiGLEGLUtility::GetAdditionalEGLAttributes(
    EGLenum platform_type,
    std::vector<EGLAttrib>* display_attributes) {
  display_attributes->push_back(EGL_PLATFORM_ANGLE_NATIVE_PLATFORM_TYPE_ANGLE);
  display_attributes->push_back(EGL_PLATFORM_GBM_KHR);
  // ANGLE on GL runs on the system's EGL, the driver of the host's GPU.
  if (std::ranges::contains(*display_attributes,
                            EGL_PLATFORM_ANGLE_TYPE_OPENGL_ANGLE) ||
      std::ranges::contains(*display_attributes,
                            EGL_PLATFORM_ANGLE_TYPE_OPENGLES_ANGLE)) {
    display_attributes->push_back(EGL_PLATFORM_ANGLE_DEVICE_TYPE_ANGLE);
    display_attributes->push_back(EGL_PLATFORM_ANGLE_DEVICE_TYPE_EGL_ANGLE);
  }
}

void DashiGLEGLUtility::ChooseEGLAlphaAndBufferSize(EGLint* alpha_size,
                                                    EGLint* buffer_size) {}

}  // namespace ui
