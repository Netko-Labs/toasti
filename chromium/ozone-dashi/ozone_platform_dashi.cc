// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/ozone_platform_dashi.h"

#include <memory>
#include <optional>
#include <string>

#include "base/command_line.h"
#include "base/environment.h"
#include "base/files/file_path.h"
#include "base/files/file_util.h"
#include "base/functional/bind.h"
#include "base/task/single_thread_task_runner.h"
#include "components/viz/common/resources/shared_image_format.h"
#include "mojo/public/cpp/bindings/binder_map.h"
#include "ui/base/cursor/cursor_factory.h"
#include "ui/ozone/platform/dashi/host/dashi_input_method.h"
#include "ui/display/types/native_display_delegate.h"
#include "ui/events/ozone/layout/keyboard_layout_engine_manager.h"
#include "ui/events/ozone/layout/stub/stub_keyboard_layout_engine.h"
#include "ui/events/platform/platform_event_source.h"
#include "ui/gfx/linux/client_native_pixmap_dmabuf.h"
#include "ui/gfx/linux/drm_util_linux.h"
#include "ui/gfx/linux/gbm_device.h"
#include "ui/ozone/common/bitmap_cursor_factory.h"
#include "ui/ozone/common/stub_overlay_manager.h"
#include "ui/ozone/platform/dashi/dashi_switches.h"
#include "ui/ozone/platform/dashi/gpu/dashi_buffer_manager_gpu.h"
#include "ui/ozone/platform/dashi/gpu/dashi_gl_egl_utility.h"
#include "ui/ozone/platform/dashi/gpu/dashi_surface_factory.h"
#include "ui/ozone/platform/dashi/host/dashi_buffer_manager_connector.h"
#include "ui/ozone/platform/dashi/host/dashi_buffer_manager_host.h"
#include "ui/ozone/platform/dashi/host/dashi_clipboard.h"
#include "ui/ozone/platform/dashi/host/dashi_input_devices.h"
#include "ui/ozone/platform/dashi/host/dashi_screen.h"
#include "ui/ozone/platform/dashi/host/dashi_window.h"
#include "ui/ozone/platform/dashi/host/dashi_window_manager.h"
#include "ui/ozone/public/gpu_platform_support_host.h"
#include "ui/ozone/public/input_controller.h"
#include "ui/ozone/public/ozone_platform.h"
#include "ui/ozone/public/ozone_switches.h"
#include "ui/ozone/public/stub_input_controller.h"
#include "ui/ozone/public/system_input_injector.h"
#include "ui/platform_window/platform_window_init_properties.h"

namespace ui {

namespace {

constexpr char kRenderNodeEnv[] = "DASHI_RENDER_NODE";
constexpr char kDefaultRenderNode[] = "/dev/dri/renderD128";

// Events reach windows straight from their sockets; this only has to exist.
class DashiPlatformEventSource : public PlatformEventSource {
 public:
  DashiPlatformEventSource() = default;
  DashiPlatformEventSource(const DashiPlatformEventSource&) = delete;
  DashiPlatformEventSource& operator=(const DashiPlatformEventSource&) =
      delete;
  ~DashiPlatformEventSource() override = default;
};

// The GPU to draw with: `--dashi-render-node`, else $DASHI_RENDER_NODE (the
// switch is copied there so the GPU process, which doesn't get our switches,
// sees it), else the first render node. It has to be the host's GPU: a
// buffer made on another one may not be importable there.
base::FilePath RenderNodePath() {
  const auto* command_line = base::CommandLine::ForCurrentProcess();
  if (command_line->HasSwitch(kDashiRenderNode)) {
    return command_line->GetSwitchValuePath(kDashiRenderNode);
  }
  std::optional<std::string> env =
      base::Environment::Create()->GetVar(kRenderNodeEnv);
  return base::FilePath(env && !env->empty() ? *env : kDefaultRenderNode);
}

bool IsShownFormat(viz::SharedImageFormat format) {
  return format == viz::SinglePlaneFormat::kBGRA_8888 ||
         format == viz::SinglePlaneFormat::kRGBA_8888 ||
         format == viz::SinglePlaneFormat::kBGRX_8888 ||
         format == viz::SinglePlaneFormat::kRGBX_8888;
}

class OzonePlatformDashi : public OzonePlatform {
 public:
  OzonePlatformDashi() = default;
  OzonePlatformDashi(const OzonePlatformDashi&) = delete;
  OzonePlatformDashi& operator=(const OzonePlatformDashi&) = delete;
  ~OzonePlatformDashi() override = default;

  // OzonePlatform:
  SurfaceFactoryOzone* GetSurfaceFactoryOzone() override {
    return surface_factory_.get();
  }
  OverlayManagerOzone* GetOverlayManager() override {
    return overlay_manager_.get();
  }
  CursorFactory* GetCursorFactory() override { return cursor_factory_.get(); }
  InputController* GetInputController() override {
    return input_controller_.get();
  }
  GpuPlatformSupportHost* GetGpuPlatformSupportHost() override {
    return connector_.get();
  }
  std::unique_ptr<SystemInputInjector> CreateSystemInputInjector() override {
    return nullptr;
  }
  std::unique_ptr<PlatformWindow> CreatePlatformWindow(
      PlatformWindowDelegate* delegate,
      PlatformWindowInitProperties properties) override {
    return std::make_unique<DashiWindow>(delegate, window_manager_.get(),
                                         buffer_manager_host_.get(),
                                         properties.bounds);
  }
  std::unique_ptr<display::NativeDisplayDelegate> CreateNativeDisplayDelegate()
      override {
    return nullptr;
  }
  std::unique_ptr<PlatformScreen> CreateScreen() override {
    return std::make_unique<DashiScreen>(window_manager_.get());
  }
  void InitScreen(PlatformScreen* screen) override {}
  std::unique_ptr<InputMethod> CreateInputMethod(
      ImeKeyEventDispatcher* ime_key_event_dispatcher,
      gfx::AcceleratedWidget widget) override {
    return std::make_unique<DashiInputMethod>(
        ime_key_event_dispatcher, window_manager_->GetWindow(widget));
  }
  bool IsWindowCompositingSupported() const override { return true; }
  // Always one: without a host that keeps the desktop's selections it keeps
  // copies inside Chrome, as Ozone's stub would.
  PlatformClipboard* GetPlatformClipboard() override {
    return clipboard_.get();
  }
  PlatformGLEGLUtility* GetPlatformGLEGLUtility() override {
    if (!gl_egl_utility_) {
      gl_egl_utility_ = std::make_unique<DashiGLEGLUtility>();
    }
    return gl_egl_utility_.get();
  }

  bool IsNativePixmapConfigSupported(viz::SharedImageFormat format,
                                     gfx::BufferUsage usage) const override {
    // Video frames (NV12, P010 from VA-API) are sampled by viz, which draws
    // them into the shown buffers: they never go to the host.
    if (!IsShownFormat(format) && !format.is_multi_plane()) {
      return false;
    }
    if (buffer_manager_gpu_ && !format.is_multi_plane()) {
      GbmDevice* device = buffer_manager_gpu_->GetGbmDevice();
      if (!device || !device->CanCreateBufferForFormat(
                         GetFourCCFormatFromSharedImageFormat(format))) {
        return false;
      }
    }
    return gfx::ClientNativePixmapDmaBuf::IsConfigurationSupported(format,
                                                                   usage);
  }

  const PlatformRuntimeProperties& GetPlatformRuntimeProperties() override {
    static PlatformRuntimeProperties properties;
    if (surface_factory_) {
      properties.supports_native_pixmaps =
          surface_factory_->SupportsNativePixmaps();
    }
    return properties;
  }

  bool InitializeUI(const InitParams& params) override {
    // Hand the render node to the GPU process (see RenderNodePath).
    const auto* command_line = base::CommandLine::ForCurrentProcess();
    if (command_line->HasSwitch(kDashiRenderNode)) {
      base::Environment::Create()->SetVar(
          kRenderNodeEnv,
          command_line->GetSwitchValuePath(kDashiRenderNode).value());
    }
    // Video decodes on the host's GPU too, as Wayland's platform hands over
    // its compositor's (WaylandConnection::SetRenderNodePath); the GPU process
    // gets the switch. Without it, VA-API takes the GPU Chrome guesses is
    // active before GL starts: on a laptop with an NVIDIA dGPU, the NVIDIA one,
    // which it then skips, and video decodes in software.
    if (!command_line->HasSwitch(switches::kRenderNodeOverride)) {
      base::CommandLine::ForCurrentProcess()->AppendSwitchPath(
          switches::kRenderNodeOverride, RenderNodePath());
    }
    // Leave Chromium's GPU crash limit intact. Viz can switch to the
    // software canvas after a failure, or start there without a render node.
    if (!base::PathIsReadable(RenderNodePath()) ||
        !base::PathIsWritable(RenderNodePath())) {
      base::CommandLine::ForCurrentProcess()->AppendSwitch("disable-gpu");
    }

    window_manager_ = std::make_unique<DashiWindowManager>();
    clipboard_ = std::make_unique<DashiClipboard>();
    window_manager_->set_clipboard(clipboard_.get());
    buffer_manager_host_ =
        std::make_unique<DashiBufferManagerHost>(window_manager_.get());
    connector_ = std::make_unique<DashiBufferManagerConnector>(
        buffer_manager_host_.get());
    if (!PlatformEventSource::GetInstance()) {
      platform_event_source_ = std::make_unique<DashiPlatformEventSource>();
    }
    AnnounceDashiInputDevices();
    // Keys come in M1, with their own message; until then, a US layout.
    keyboard_layout_engine_ = std::make_unique<StubKeyboardLayoutEngine>();
    KeyboardLayoutEngineManager::SetKeyboardLayoutEngine(
        keyboard_layout_engine_.get());
    overlay_manager_ = std::make_unique<StubOverlayManager>();
    input_controller_ = std::make_unique<StubInputController>();
    cursor_factory_ = std::make_unique<BitmapCursorFactory>();
    return true;
  }

  void InitializeGPU(const InitParams& params) override {
    buffer_manager_gpu_ =
        std::make_unique<DashiBufferManagerGpu>(RenderNodePath());
    surface_factory_ =
        std::make_unique<DashiSurfaceFactory>(buffer_manager_gpu_.get());
    if (!overlay_manager_) {
      overlay_manager_ = std::make_unique<StubOverlayManager>();
    }
  }

  void AddInterfaces(mojo::BinderMap* binders) override {
    // On the GPU process's main thread, where the buffer manager talks mojo.
    auto runner = buffer_manager_gpu_->gpu_thread_runner();
    if (!runner) {
      runner = base::SingleThreadTaskRunner::GetCurrentDefault();
    }
    binders->Add<ozone::mojom::DashiBufferManagerGpu>(
        base::BindRepeating(&DashiBufferManagerGpu::AddBinding,
                            base::Unretained(buffer_manager_gpu_.get())),
        runner);
  }

 private:
  // Browser process.
  // Before the window manager, which points at it, so it goes after.
  std::unique_ptr<DashiClipboard> clipboard_;
  std::unique_ptr<DashiWindowManager> window_manager_;
  std::unique_ptr<DashiBufferManagerHost> buffer_manager_host_;
  std::unique_ptr<DashiBufferManagerConnector> connector_;
  std::unique_ptr<PlatformEventSource> platform_event_source_;
  std::unique_ptr<KeyboardLayoutEngine> keyboard_layout_engine_;
  std::unique_ptr<InputController> input_controller_;
  std::unique_ptr<CursorFactory> cursor_factory_;

  // GPU process (both, in a single-process browser).
  std::unique_ptr<DashiBufferManagerGpu> buffer_manager_gpu_;
  std::unique_ptr<DashiSurfaceFactory> surface_factory_;
  std::unique_ptr<OverlayManagerOzone> overlay_manager_;
  std::unique_ptr<DashiGLEGLUtility> gl_egl_utility_;
};

}  // namespace

OzonePlatform* CreateOzonePlatformDashi() {
  return new OzonePlatformDashi();
}

}  // namespace ui
