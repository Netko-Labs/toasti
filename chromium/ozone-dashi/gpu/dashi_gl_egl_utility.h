// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_GPU_DASHI_GL_EGL_UTILITY_H_
#define UI_OZONE_PLATFORM_DASHI_GPU_DASHI_GL_EGL_UTILITY_H_

#include <vector>

#include "ui/ozone/public/platform_gl_egl_utility.h"

namespace ui {

// Tells ANGLE that the native display is a GBM device. Without it ANGLE
// asks the system EGL for eglGetDisplay(device), and Mesa, guessing the
// platform, takes the gbm_device for a wl_display and crashes.
class DashiGLEGLUtility : public PlatformGLEGLUtility {
 public:
  DashiGLEGLUtility();
  DashiGLEGLUtility(const DashiGLEGLUtility&) = delete;
  DashiGLEGLUtility& operator=(const DashiGLEGLUtility&) = delete;
  ~DashiGLEGLUtility() override;

  // PlatformGLEGLUtility:
  void GetAdditionalEGLAttributes(
      EGLenum platform_type,
      std::vector<EGLAttrib>* display_attributes) override;
  void ChooseEGLAlphaAndBufferSize(EGLint* alpha_size,
                                   EGLint* buffer_size) override;
};

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_GPU_DASHI_GL_EGL_UTILITY_H_
