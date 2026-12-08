// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/host/dashi_buffer_manager_connector.h"

#include "mojo/public/cpp/bindings/remote.h"
#include "ui/ozone/platform/dashi/host/dashi_buffer_manager_host.h"
#include "ui/ozone/platform/dashi/mojom/dashi_buffer_manager.mojom.h"

namespace ui {

DashiBufferManagerConnector::DashiBufferManagerConnector(
    DashiBufferManagerHost* host)
    : host_(host) {}

DashiBufferManagerConnector::~DashiBufferManagerConnector() = default;

void DashiBufferManagerConnector::OnChannelDestroyed(int host_id) {
  if (host_id == host_id_) {
    host_->OnChannelDestroyed();
  }
}

void DashiBufferManagerConnector::OnGpuServiceLaunched(
    int host_id,
    GpuHostBindInterfaceCallback binder,
    GpuHostTerminateCallback terminate_callback) {
  host_id_ = host_id;
  mojo::Remote<ozone::mojom::DashiBufferManagerGpu> gpu;
  binder.Run(ozone::mojom::DashiBufferManagerGpu::Name_,
             gpu.BindNewPipeAndPassReceiver().PassPipe());
  gpu->Initialize(host_->BindInterface());
  host_->SetGpu(std::move(gpu));
}

}  // namespace ui
