// Copyright 2026 Netko Labs. MIT license.
#ifndef CONTENT_PUBLIC_BROWSER_TOASTI_MAC_H_
#define CONTENT_PUBLIC_BROWSER_TOASTI_MAC_H_

#include "base/values.h"
#include "content/common/content_export.h"
#include "ui/gfx/geometry/rect.h"
#include "ui/gfx/geometry/size.h"

namespace content {
class RenderWidgetHostView;
class WebContents;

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
// `bounds` are on the desktop, from the primary display's top left.
CONTENT_EXPORT void Layout(RenderWidgetHostView* view,
                           gfx::Rect bounds,
                           float scale,
                           bool focused);
CONTENT_EXPORT void Input(WebContents* page, const base::DictValue& event);
}  // namespace toasti
}  // namespace content

#endif
