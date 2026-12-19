// Copyright 2026 Toasti contributors. MIT licensed.
#ifndef CONTENT_BROWSER_DEVTOOLS_PROTOCOL_TOASTI_FRAME_STREAM_H_
#define CONTENT_BROWSER_DEVTOOLS_PROTOCOL_TOASTI_FRAME_STREAM_H_

#include <array>
#include <cstdint>
#include <map>
#include <memory>
#include <optional>
#include <utility>
#include <vector>

#include "base/command_line.h"
#include "base/functional/callback.h"
#include "base/process/process_handle.h"
#include "components/viz/host/host_frame_sink_manager.h"
#include "content/browser/compositor/surface_utils.h"
#include "content/browser/gpu/gpu_data_manager_impl.h"
#include "media/capture/mojom/video_capture_buffer.mojom.h"

namespace content::protocol {

// The trusted Toasti pipe uses Page events only for control. Viz owns the
// pixels. Keep its buffer and delivery callback alive until Mirin has finished
// reading the resource. Dropping the callback returns it to the producer.
class ToastiFrameStream final : public viz::mojom::FrameSinkVideoConsumer {
 public:
  using Send = base::RepeatingCallback<void(std::vector<uint8_t>, int)>;

  ToastiFrameStream(const viz::FrameSinkId& target,
                    const gfx::Size& size,
                    bool prefer_dxgi,
                    Send send)
      : send_(std::move(send)),
        capturer_(GetHostFrameSinkManager()->CreateVideoCapturer()) {
    capturer_->SetFormat(media::PIXEL_FORMAT_ARGB);
    capturer_->SetMinCapturePeriod(base::Hertz(120));
    capturer_->SetMinSizeChangePeriod(base::TimeDelta());
    capturer_->SetResolutionConstraints(size, size, false);
    SetTarget(target);
    using Preference = viz::mojom::BufferFormatPreference;
    auto* gpu = GpuDataManagerImpl::GetInstance();
    const bool use_texture = prefer_dxgi && gpu->HardwareAccelerationEnabled() &&
                             !gpu->IsGpuCompositingDisabled();
    capturer_->Start(this, use_texture ? Preference::kPreferMappableSharedImage
                                        : Preference::kDefault);
  }

  ~ToastiFrameStream() override { capturer_->StopAndResetConsumer(); }

  void SetTarget(const viz::FrameSinkId& target) {
    newest_.reset();
    capturer_->ChangeTarget(viz::VideoCaptureTarget(target));
  }

  void Release(int id) {
    if (in_flight_.erase(id) && newest_) {
      auto frame = std::move(*newest_);
      newest_.reset();
      Publish(std::move(frame));
    }
  }

 private:
  using Callback =
      mojo::PendingRemote<viz::mojom::FrameSinkVideoConsumerFrameCallbacks>;

  struct Frame {
    media::mojom::VideoBufferHandlePtr buffer;
    Callback callback;
    std::array<uint32_t, 8> descriptor;
  };

  void OnFrameCaptured(media::mojom::VideoBufferHandlePtr buffer,
                       media::mojom::VideoFrameInfoPtr info,
                       const gfx::Rect& content,
                       Callback callback) override {
    if (info->pixel_format != media::PIXEL_FORMAT_ARGB || info->strides ||
        content.IsEmpty() || !gfx::Rect(info->coded_size).Contains(content) ||
        info->coded_size.width() > 8192 || info->coded_size.height() > 8192) {
      return;
    }
    const uint32_t stride = info->coded_size.width() * 4;
    HANDLE handle = nullptr;
    uint32_t kind = 0;
    if (buffer->is_read_only_shmem_region()) {
      const auto& region = buffer->get_read_only_shmem_region();
      if (!region.IsValid() ||
          region.GetSize() < stride * info->coded_size.height()) {
        return;
      }
      handle = region.GetPlatformHandle();
      kind = 1;
    } else if (buffer->is_gpu_memory_buffer_handle()) {
      const auto& gpu = buffer->get_gpu_memory_buffer_handle();
      if (gpu.type == gfx::DXGI_SHARED_HANDLE && gpu.dxgi_handle().IsValid()) {
        handle = gpu.dxgi_handle().buffer_handle();
        kind = 2;
      }
    }
    if (!handle) {
      return;
    }

    // Windows kernel handles are 32-bit values even in 64-bit processes.
    // TSF1, kind, owner pid, handle, visible size, byte stride and byte offset.
    Frame frame{std::move(buffer), std::move(callback),
                {0x31465354, kind, base::GetCurrentProcId(),
                 static_cast<uint32_t>(reinterpret_cast<uintptr_t>(handle)),
                 static_cast<uint32_t>(content.width()),
                 static_cast<uint32_t>(content.height()), stride,
                 content.y() * stride + content.x() * 4}};
    if (in_flight_.size() >= 2) {
      newest_ = std::move(frame);
    } else {
      Publish(std::move(frame));
    }
  }

  void Publish(Frame frame) {
    // UI sequence only. Keep IDs distinct across tab switches and resizes.
    static uint32_t next_id = 0;
    next_id = next_id % 0x7fffffff + 1;
    const int id = static_cast<int>(next_id);
    auto bytes = base::as_byte_span(frame.descriptor);
    std::vector<uint8_t> descriptor(bytes.begin(), bytes.end());
    in_flight_.emplace(id, std::move(frame));
    send_.Run(std::move(descriptor), id);
  }

  void OnNewCaptureVersion(const media::CaptureVersion&) override {}
  void OnFrameWithEmptyRegionCapture() override {}
  void OnStopped() override {}
  void OnLog(const std::string&) override {}

  const Send send_;
  std::map<int, Frame> in_flight_;
  std::optional<Frame> newest_;
  std::unique_ptr<viz::ClientFrameSinkVideoCapturer> capturer_;
};

}  // namespace content::protocol

#endif  // CONTENT_BROWSER_DEVTOOLS_PROTOCOL_TOASTI_FRAME_STREAM_H_
