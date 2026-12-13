// Copyright 2026 Netko Labs. MIT license.
#ifndef CONTENT_PUBLIC_BROWSER_TOASTI_MAC_H_
#define CONTENT_PUBLIC_BROWSER_TOASTI_MAC_H_

#include "base/values.h"
#include "content/common/content_export.h"
#include "ui/gfx/geometry/size.h"

namespace content {
class RenderWidgetHostView;

namespace toasti {
// All calls on Chromium's UI thread. Only the owner of the active
// WebContents accepts its primary widget's compositor context.
class LayerClient {
 public:
  virtual bool Present(RenderWidgetHostView* view,
                       uint32_t context,
                       gfx::Size pixels,
                       float scale) = 0;

 protected:
  virtual ~LayerClient() = default;
};

CONTENT_EXPORT void SetClient(LayerClient* client);
CONTENT_EXPORT void Layout(RenderWidgetHostView* view,
                           gfx::Size size,
                           float scale,
                           bool focused);
CONTENT_EXPORT void Input(RenderWidgetHostView* view,
                          const base::DictValue& event);
}  // namespace toasti
}  // namespace content

#endif
