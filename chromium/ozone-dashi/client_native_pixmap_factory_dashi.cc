// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/client_native_pixmap_factory_dashi.h"

#include "ui/gfx/linux/client_native_pixmap_factory_dmabuf.h"

namespace ui {

gfx::ClientNativePixmapFactory* CreateClientNativePixmapFactoryDashi() {
  return gfx::CreateClientNativePixmapFactoryDmabuf();
}

}  // namespace ui
