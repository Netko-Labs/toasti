// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/host/dashi_screen.h"

#include "ui/display/display.h"
#include "ui/gfx/geometry/rect.h"

namespace ui {

namespace {

constexpr int64_t kDisplayId = 1;
// A display big enough for any window the host gives; its own size means
// little, since every window is sized by its host.
constexpr gfx::Size kDisplaySizeInPixels(7680, 4320);

display::Display MakeDisplay(float scale) {
  display::Display display(kDisplayId);
  display.SetScaleAndBounds(scale, gfx::Rect(kDisplaySizeInPixels));
  return display;
}

}  // namespace

DashiScreen::DashiScreen(DashiWindowManager* manager) : manager_(manager) {
  display_list_.AddDisplay(MakeDisplay(1.f),
                           display::DisplayList::Type::PRIMARY);
  manager_->AddObserver(this);
}

DashiScreen::~DashiScreen() {
  manager_->RemoveObserver(this);
}

const std::vector<display::Display>& DashiScreen::GetAllDisplays() const {
  return display_list_.displays();
}

display::Display DashiScreen::GetPrimaryDisplay() const {
  return display_list_.displays().front();
}

display::Display DashiScreen::GetDisplayForAcceleratedWidget(
    gfx::AcceleratedWidget widget) const {
  return GetPrimaryDisplay();
}

gfx::Point DashiScreen::GetCursorScreenPoint() const {
  return gfx::Point();
}

gfx::AcceleratedWidget DashiScreen::GetAcceleratedWidgetAtScreenPoint(
    const gfx::Point& point) const {
  return gfx::kNullAcceleratedWidget;
}

display::Display DashiScreen::GetDisplayNearestPoint(
    const gfx::Point& point) const {
  return GetPrimaryDisplay();
}

display::Display DashiScreen::GetDisplayMatching(
    const gfx::Rect& match_rect) const {
  return GetPrimaryDisplay();
}

void DashiScreen::AddObserver(display::DisplayObserver* observer) {
  display_list_.AddObserver(observer);
}

void DashiScreen::RemoveObserver(display::DisplayObserver* observer) {
  display_list_.RemoveObserver(observer);
}

void DashiScreen::OnWindowScaleChanged(DashiWindow* window, float scale) {
  // M0 has one scale for all windows: the last one a host said.
  display_list_.UpdateDisplay(MakeDisplay(scale));
}

}  // namespace ui
