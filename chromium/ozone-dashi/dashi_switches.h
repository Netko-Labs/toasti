// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_DASHI_SWITCHES_H_
#define UI_OZONE_PLATFORM_DASHI_DASHI_SWITCHES_H_

namespace ui {

// The first window's embed socket path; the Metal host's `embed` node
// connects to it.
inline constexpr char kDashiEmbedSocket[] = "dashi-embed-socket";

// The DRM render node viz allocates on; it must be the GPU the Metal host
// renders with (also $DASHI_RENDER_NODE; default /dev/dri/renderD128).
inline constexpr char kDashiRenderNode[] = "dashi-render-node";

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_DASHI_SWITCHES_H_
