// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_HOST_DASHI_SCREEN_H_
#define UI_OZONE_PLATFORM_DASHI_HOST_DASHI_SCREEN_H_

#include <vector>

#include "base/memory/raw_ptr.h"
#include "ui/display/display_list.h"
#include "ui/ozone/platform/dashi/host/dashi_window_manager.h"
#include "ui/ozone/public/platform_screen.h"

namespace ui {

// One display, whose scale is the Metal host's: the browser's windows are
// rectangles in a Metal window, so the screen they're on is whatever that
// window is on, at its scale.
class DashiScreen : public PlatformScreen,
                    public DashiWindowManager::Observer {
 public:
  explicit DashiScreen(DashiWindowManager* manager);
  DashiScreen(const DashiScreen&) = delete;
  DashiScreen& operator=(const DashiScreen&) = delete;
  ~DashiScreen() override;

  // PlatformScreen:
  const std::vector<display::Display>& GetAllDisplays() const override;
  display::Display GetPrimaryDisplay() const override;
  display::Display GetDisplayForAcceleratedWidget(
      gfx::AcceleratedWidget widget) const override;
  gfx::Point GetCursorScreenPoint() const override;
  gfx::AcceleratedWidget GetAcceleratedWidgetAtScreenPoint(
      const gfx::Point& point) const override;
  display::Display GetDisplayNearestPoint(
      const gfx::Point& point) const override;
  display::Display GetDisplayMatching(
      const gfx::Rect& match_rect) const override;
  void AddObserver(display::DisplayObserver* observer) override;
  void RemoveObserver(display::DisplayObserver* observer) override;

  // DashiWindowManager::Observer:
  void OnWindowScaleChanged(DashiWindow* window, float scale) override;

 private:
  const raw_ptr<DashiWindowManager> manager_;
  display::DisplayList display_list_;
};

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_HOST_DASHI_SCREEN_H_
