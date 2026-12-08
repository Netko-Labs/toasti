// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/host/dashi_window_manager.h"

#include <unistd.h>

#include "base/command_line.h"
#include "base/environment.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/stringprintf.h"
#include "ui/ozone/platform/dashi/dashi_switches.h"

namespace ui {

DashiWindowManager::DashiWindowManager() = default;
DashiWindowManager::~DashiWindowManager() = default;

gfx::AcceleratedWidget DashiWindowManager::AddWindow(DashiWindow* window) {
  gfx::AcceleratedWidget widget = next_widget_++;
  windows_[widget] = window;
  return widget;
}

void DashiWindowManager::RemoveWindow(gfx::AcceleratedWidget widget) {
  windows_.erase(widget);
}

DashiWindow* DashiWindowManager::GetWindow(
    gfx::AcceleratedWidget widget) const {
  auto it = windows_.find(widget);
  return it == windows_.end() ? nullptr : it->second.get();
}

base::FilePath DashiWindowManager::SocketPathFor(
    gfx::AcceleratedWidget widget) const {
  const base::CommandLine* command_line =
      base::CommandLine::ForCurrentProcess();
  base::FilePath first = command_line->GetSwitchValuePath(kDashiEmbedSocket);
  if (first.empty()) {
    std::string runtime =
        base::Environment::Create()->GetVar("XDG_RUNTIME_DIR").value_or("/tmp");
    first = base::FilePath(runtime).Append(
        base::StringPrintf("dashi-browser-%d.sock", getpid()));
  }
  if (widget == 1) {
    return first;
  }
  return base::FilePath(first.value() + "-" + base::NumberToString(widget));
}

void DashiWindowManager::AddObserver(Observer* observer) {
  observers_.AddObserver(observer);
}

void DashiWindowManager::RemoveObserver(Observer* observer) {
  observers_.RemoveObserver(observer);
}

void DashiWindowManager::NotifyScaleChanged(DashiWindow* window,
                                            float scale) {
  for (auto& observer : observers_) {
    observer.OnWindowScaleChanged(window, scale);
  }
}

}  // namespace ui
