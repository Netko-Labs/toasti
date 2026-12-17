// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_HOST_DASHI_WINDOW_MANAGER_H_
#define UI_OZONE_PLATFORM_DASHI_HOST_DASHI_WINDOW_MANAGER_H_

#include "base/containers/flat_map.h"
#include "base/files/file_path.h"
#include "base/memory/raw_ptr.h"
#include "base/observer_list.h"
#include "ui/gfx/native_ui_types.h"

namespace ui {

class DashiClipboard;
class DashiWindow;

// The browser process's windows, by widget, and where each one's socket is.
class DashiWindowManager {
 public:
  class Observer : public base::CheckedObserver {
   public:
    // A window's host said its scale changed (the screen follows it).
    virtual void OnWindowScaleChanged(DashiWindow* window, float scale) = 0;
  };

  DashiWindowManager();
  DashiWindowManager(const DashiWindowManager&) = delete;
  DashiWindowManager& operator=(const DashiWindowManager&) = delete;
  ~DashiWindowManager();

  gfx::AcceleratedWidget AddWindow(DashiWindow* window);
  void RemoveWindow(gfx::AcceleratedWidget widget);
  DashiWindow* GetWindow(gfx::AcceleratedWidget widget) const;
  const base::flat_map<gfx::AcceleratedWidget, raw_ptr<DashiWindow>>& windows()
      const {
    return windows_;
  }

  // `--dashi-embed-socket` (or $XDG_RUNTIME_DIR/dashi-browser-<pid>.sock)
  // for the first window, with "-<n>" for the n-th after it.
  base::FilePath SocketPathFor(gfx::AcceleratedWidget widget) const;

  void AddObserver(Observer* observer);
  void RemoveObserver(Observer* observer);
  void NotifyScaleChanged(DashiWindow* window, float scale);

  // The desktop's clipboard, which the windows' hosts keep (the platform's).
  DashiClipboard* clipboard() const { return clipboard_; }
  void set_clipboard(DashiClipboard* clipboard) { clipboard_ = clipboard; }

 private:
  base::flat_map<gfx::AcceleratedWidget, raw_ptr<DashiWindow>> windows_;
  gfx::AcceleratedWidget next_widget_ = 1;
  base::ObserverList<Observer> observers_;
  raw_ptr<DashiClipboard> clipboard_ = nullptr;
};

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_HOST_DASHI_WINDOW_MANAGER_H_
