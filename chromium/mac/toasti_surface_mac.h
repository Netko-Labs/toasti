// Copyright 2026 Netko Labs. MIT license.
// Included by devtools_video_consumer.cc on macOS only.
#ifndef CONTENT_BROWSER_DEVTOOLS_TOASTI_SURFACE_MAC_H_
#define CONTENT_BROWSER_DEVTOOLS_TOASTI_SURFACE_MAC_H_

#include <IOSurface/IOSurface.h>
#include <dispatch/dispatch.h>
#include <mach/mach.h>
#include <servers/bootstrap.h>

#include "base/apple/scoped_mach_port.h"
#include "base/command_line.h"
#include "content/browser/gpu/gpu_data_manager_impl.h"
#include "ui/gfx/gpu_memory_buffer_handle.h"

namespace content::toasti {

inline base::apple::ScopedMachSendRight Connect(const std::string& token) {
  const auto* args = base::CommandLine::ForCurrentProcess();
  if (!args->HasSwitch("toasti-iosurface") ||
      !args->HasSwitch("remote-debugging-pipe") ||
      !args->HasSwitch("headless") || token.size() != 32 ||
      token.find_first_not_of("0123456789abcdef") != std::string::npos ||
      GpuDataManagerImpl::GetInstance()->IsGpuCompositingDisabled()) {
    return {};
  }
  std::string service = "dev.netko.toasti." + token;
  mach_port_t port = MACH_PORT_NULL;
  if (bootstrap_look_up(bootstrap_port, service.c_str(), &port) !=
      KERN_SUCCESS) {
    return {};
  }
  return base::apple::ScopedMachSendRight(port);
}

using FrameDone =
    mojo::PendingRemote<viz::mojom::FrameSinkVideoConsumerFrameCallbacks>;

// Viz gives us a completed GPU write. Keep its pool slot checked out until
// Metal releases the send-once right. Process exit has the same effect.
struct Lease {
  base::apple::ScopedMachReceiveRight receive;
  FrameDone done;
  dispatch_source_t source;

  static void Released(void* context) {
    auto* lease = static_cast<Lease*>(context);
    dispatch_source_cancel(lease->source);
  }

  static void Destroy(void* context) {
    auto* lease = static_cast<Lease*>(context);
    dispatch_release(lease->source);
    delete lease;
  }
};

inline void Send(mach_port_t destination,
                 const gfx::GpuMemoryBufferHandle& handle,
                 bool fills_frame,
                 FrameDone done) {
  if (handle.type != gfx::IO_SURFACE_BUFFER || !handle.io_surface()) {
    return;
  }
  base::apple::ScopedMachSendRight surface(
      IOSurfaceCreateMachPort(handle.io_surface().get()));
  base::apple::ScopedMachReceiveRight release;
  if (!surface.is_valid() ||
      !base::apple::CreateMachPort(&release, nullptr)) {
    return;
  }
  struct Message {
    mach_msg_header_t header;
    mach_msg_body_t body;
    mach_msg_port_descriptor_t surface;
  } msg = {};
  static_assert(sizeof(Message) == 40);
  msg.header.msgh_bits = MACH_MSGH_BITS_COMPLEX |
      MACH_MSGH_BITS(MACH_MSG_TYPE_COPY_SEND, MACH_MSG_TYPE_MAKE_SEND_ONCE);
  msg.header.msgh_remote_port = destination;
  msg.header.msgh_local_port = release.get();
  // A late bootstrap resize can letterbox a capture even though the
  // renderer reports the requested viewport. Signal a metrics retry.
  msg.header.msgh_id = fills_frame ? 0x544f4153 : 0x544f4154;
  msg.body.msgh_descriptor_count = 1;
  msg.surface.name = surface.get();
  msg.surface.disposition = MACH_MSG_TYPE_COPY_SEND;
  msg.surface.type = MACH_MSG_PORT_DESCRIPTOR;

  // A full or closed receiver drops this frame without blocking Chrome's UI.
  if (mach_msg(&msg.header, MACH_SEND_MSG | MACH_SEND_TIMEOUT, sizeof(msg),
               0, MACH_PORT_NULL, 0, MACH_PORT_NULL) != MACH_MSG_SUCCESS) {
    return;
  }
  dispatch_source_t source = dispatch_source_create(
      DISPATCH_SOURCE_TYPE_MACH_RECV, release.get(), 0,
      dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0));
  auto* lease = new Lease{std::move(release), std::move(done), source};
  dispatch_set_context(source, lease);
  dispatch_source_set_event_handler_f(source, &Lease::Released);
  dispatch_source_set_cancel_handler_f(source, &Lease::Destroy);
  dispatch_resume(source);
}

}  // namespace content::toasti

#endif  // CONTENT_BROWSER_DEVTOOLS_TOASTI_SURFACE_MAC_H_
