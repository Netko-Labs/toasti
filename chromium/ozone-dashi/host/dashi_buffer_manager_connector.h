// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_HOST_DASHI_BUFFER_MANAGER_CONNECTOR_H_
#define UI_OZONE_PLATFORM_DASHI_HOST_DASHI_BUFFER_MANAGER_CONNECTOR_H_

#include "base/memory/raw_ptr.h"
#include "ui/ozone/public/gpu_platform_support_host.h"

namespace ui {

class DashiBufferManagerHost;

// Connects the buffer manager's two ends whenever a GPU process starts.
class DashiBufferManagerConnector : public GpuPlatformSupportHost {
 public:
  explicit DashiBufferManagerConnector(DashiBufferManagerHost* host);
  DashiBufferManagerConnector(const DashiBufferManagerConnector&) = delete;
  DashiBufferManagerConnector& operator=(const DashiBufferManagerConnector&) =
      delete;
  ~DashiBufferManagerConnector() override;

  // GpuPlatformSupportHost:
  void OnChannelDestroyed(int host_id) override;
  void OnGpuServiceLaunched(int host_id,
                            GpuHostBindInterfaceCallback binder,
                            GpuHostTerminateCallback terminate_callback) override;

 private:
  const raw_ptr<DashiBufferManagerHost> host_;
  int host_id_ = -1;
};

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_HOST_DASHI_BUFFER_MANAGER_CONNECTOR_H_
