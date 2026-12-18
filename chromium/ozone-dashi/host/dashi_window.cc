// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/host/dashi_window.h"

#include <algorithm>
#include <cmath>
#include <utility>

#include "base/functional/bind.h"
#include "base/logging.h"
#include "base/numerics/safe_conversions.h"
#include "base/time/time.h"
#include "third_party/abseil-cpp/absl/functional/overload.h"
#include "ui/base/cursor/mojom/cursor_type.mojom-shared.h"
#include "ui/base/cursor/platform_cursor.h"
#include "ui/events/event.h"
#include "ui/events/event_constants.h"
#include "ui/events/types/event_type.h"
#include "ui/gfx/geometry/point_f.h"
#include "ui/gfx/geometry/vector2d.h"
#include "ui/gfx/presentation_feedback.h"
#include "ui/ozone/common/bitmap_cursor.h"
#include "ui/ozone/platform/dashi/host/dashi_buffer.h"
#include "ui/ozone/platform/dashi/host/dashi_buffer_manager_host.h"
#include "ui/ozone/platform/dashi/host/dashi_clipboard.h"
#include "ui/ozone/platform/dashi/host/dashi_input_method.h"
#include "ui/ozone/platform/dashi/host/dashi_keys.h"
#include "ui/ozone/platform/dashi/host/dashi_window_manager.h"
#include "ui/ozone/platform/dashi/host/frame_sender.h"

namespace ui {

namespace {

// The host's shape for Chromium's cursor; a bitmap of the page's own
// (`cursor: url(…)`) and the panning ones are the default for now.
embed::Cursor CursorShape(mojom::CursorType type) {
  using Type = mojom::CursorType;
  switch (type) {
    case Type::kHand:
      return embed::Cursor::kPointer;
    case Type::kIBeam:
      return embed::Cursor::kText;
    case Type::kCross:
    case Type::kCell:
      return embed::Cursor::kCrosshair;
    case Type::kGrab:
    case Type::kMove:
      return embed::Cursor::kGrab;
    case Type::kGrabbing:
      return embed::Cursor::kGrabbing;
    case Type::kNotAllowed:
    case Type::kNoDrop:
    case Type::kDndNone:
      return embed::Cursor::kNotAllowed;
    case Type::kEastResize:
    case Type::kWestResize:
    case Type::kEastWestResize:
      return embed::Cursor::kEwResize;
    case Type::kNorthResize:
    case Type::kSouthResize:
    case Type::kNorthSouthResize:
      return embed::Cursor::kNsResize;
    case Type::kNorthEastResize:
    case Type::kSouthWestResize:
    case Type::kNorthEastSouthWestResize:
      return embed::Cursor::kNeswResize;
    case Type::kNorthWestResize:
    case Type::kSouthEastResize:
    case Type::kNorthWestSouthEastResize:
      return embed::Cursor::kNwseResize;
    case Type::kColumnResize:
      return embed::Cursor::kColResize;
    case Type::kRowResize:
      return embed::Cursor::kRowResize;
    case Type::kVerticalText:
      return embed::Cursor::kVerticalText;
    case Type::kContextMenu:
      return embed::Cursor::kContextMenu;
    case Type::kCopy:
    case Type::kDndCopy:
      return embed::Cursor::kCopy;
    case Type::kAlias:
    case Type::kDndLink:
      return embed::Cursor::kAlias;
    default:
      return embed::Cursor::kDefault;
  }
}

int ModifierFlags(uint32_t modifiers) {
  int flags = 0;
  if (modifiers & embed::kShift) {
    flags |= EF_SHIFT_DOWN;
  }
  if (modifiers & embed::kControl) {
    flags |= EF_CONTROL_DOWN;
  }
  if (modifiers & embed::kAlt) {
    flags |= EF_ALT_DOWN;
  }
  if (modifiers & embed::kSuper) {
    flags |= EF_COMMAND_DOWN;
  }
  return flags;
}

int ButtonFlag(uint32_t button) {
  switch (button) {
    case 1:
      return EF_LEFT_MOUSE_BUTTON;
    case 2:
      return EF_MIDDLE_MOUSE_BUTTON;
    case 3:
      return EF_RIGHT_MOUSE_BUTTON;
    default:
      return 0;
  }
}

// The refresh assumed until the host says.
constexpr base::TimeDelta kAssumedInterval = base::Hertz(60);

}  // namespace

DashiWindow::DashiWindow(PlatformWindowDelegate* delegate,
                         DashiWindowManager* manager,
                         DashiBufferManagerHost* buffer_manager,
                         const gfx::Rect& bounds)
    : delegate_(delegate),
      manager_(manager),
      buffer_manager_(buffer_manager),
      bounds_(gfx::Rect(bounds.size())) {
  widget_ = manager_->AddWindow(this);
  link_ = std::make_unique<EmbedLink>(manager_->SocketPathFor(widget_), this);
  frames_ = std::make_unique<FrameSender>(
      link_.get(), base::BindRepeating(&DashiWindow::OnFrameTaken,
                                       weak_factory_.GetWeakPtr()));
  link_->Listen();
  LOG(INFO) << "dashi: window " << widget_ << " waits for its Metal host at "
            << link_->path();
  delegate_->OnAcceleratedWidgetAvailable(widget_);
}

DashiWindow::~DashiWindow() {
  if (input_method_) {
    input_method_->OnWindowGone();
  }
  if (manager_->clipboard()) {
    manager_->clipboard()->OnLinkGone(link_.get());
  }
  frames_.reset();
  link_.reset();
  manager_->RemoveWindow(widget_);
}

void DashiWindow::CommitFrame(uint32_t frame_id, const DashiBuffer& buffer) {
  const base::TimeTicks now = base::TimeTicks::Now();
  if (!last_commit_.is_null()) {
    commit_gaps_ += now - last_commit_;
  }
  last_commit_ = now;
  committed_at_[frame_id] = now;
  frames_->Commit(frame_id, buffer);
}

void DashiWindow::RetireBuffer(uint32_t buffer_id) {
  frames_->Retire(buffer_id);
}

void DashiWindow::OnPresented(const embed::Presented& presented) {
  const base::TimeTicks now = base::TimeTicks::Now();
  base::TimeTicks at =
      base::TimeTicks() +
      base::Nanoseconds(base::saturated_cast<int64_t>(presented.time_ns));
  // Not our clock (a host in another namespace, or a bad one): when it
  // arrived is close enough.
  if (at > now || now - at > base::Seconds(1)) {
    at = now;
  }
  shown_at_ = at;
  const base::TimeDelta interval = base::Nanoseconds(presented.interval_ns);
  if (interval >= base::Milliseconds(2) &&
      interval <= base::Milliseconds(100) && interval != refresh_interval_) {
    LOG(INFO) << "dashi: window " << widget_ << ": the host refreshes at "
              << 1.0 / interval.InSecondsF() << " Hz";
    refresh_interval_ = interval;
  }
}

void DashiWindow::OnFrameTaken(uint32_t frame_id, bool presented) {
  const base::TimeTicks now = base::TimeTicks::Now();
  base::TimeTicks committed = now;
  if (auto it = committed_at_.find(frame_id); it != committed_at_.end()) {
    committed = it->second;
  }
  // Frame N is taken when the host releases N-1, a paint after N was first
  // painted, so the last `presented` is N's (or a later frame's, if N was
  // skipped). The first frame is taken before any paint: the last
  // `presented` is older than it, and viz refuses a time before the draw.
  gfx::PresentationFeedback feedback = gfx::PresentationFeedback::Failure();
  if (presented && (shown_at_.is_null() || shown_at_ < committed)) {
    feedback = gfx::PresentationFeedback(
        now, refresh_interval_.is_zero() ? kAssumedInterval : refresh_interval_,
        /*flags=*/0);
  } else if (presented) {
    feedback = gfx::PresentationFeedback(
        shown_at_,
        refresh_interval_.is_zero() ? kAssumedInterval : refresh_interval_,
        refresh_interval_.is_zero() ? 0 : gfx::PresentationFeedback::kVSync);
  }
  buffer_manager_->OnFrameTaken(widget_, frame_id, feedback);
  // M0 diagnostics: what reached the host, every 2 s while frames flow.
  (presented ? frames_shown_ : frames_dropped_)++;
  if (auto it = committed_at_.find(frame_id); it != committed_at_.end()) {
    const base::TimeDelta held = now - it->second;
    held_ += held;
    held_max_ = std::max(held_max_, held);
    committed_at_.erase(it);
  }
  if (stats_since_.is_null()) {
    stats_since_ = now;
  } else if (now - stats_since_ >= base::Seconds(2)) {
    LOG(INFO) << "dashi: window " << widget_ << ": " << frames_shown_
              << " frames to the host, " << frames_dropped_ << " dropped in "
              << (now - stats_since_).InSecondsF() << " s; commit to ack "
              << (held_ / std::max(1, frames_shown_ + frames_dropped_))
                     .InMillisecondsF()
              << " ms (max " << held_max_.InMillisecondsF()
              << "), between commits "
              << (commit_gaps_ / std::max(1, frames_shown_ + frames_dropped_))
                     .InMillisecondsF()
              << " ms";
    held_ = held_max_ = commit_gaps_ = base::TimeDelta();
    frames_shown_ = frames_dropped_ = 0;
    stats_since_ = now;
  }
}

void DashiWindow::OnHostConnected() {
  LOG(INFO) << "dashi: window " << widget_ << ": a Metal host connected";
  frames_->OnHostConnected();
  if (cursor_ != embed::Cursor::kDefault) {
    link_->Send(embed::EncodeCursor(cursor_));
  }
  if (text_input_.enabled) {
    link_->Send(embed::EncodeTextInput(text_input_));
  }
}

void DashiWindow::SetInputMethod(DashiInputMethod* input_method) {
  input_method_ = input_method;
}

void DashiWindow::SetTextInput(const embed::TextInput& text_input) {
  const embed::TextInput& was = text_input_;
  if (was.enabled == text_input.enabled && was.x == text_input.x &&
      was.y == text_input.y && was.width == text_input.width &&
      was.height == text_input.height) {
    return;
  }
  text_input_ = text_input;
  if (link_->is_connected()) {
    link_->Send(embed::EncodeTextInput(text_input_));
  }
}

void DashiWindow::OnHostDisconnected() {
  LOG(INFO) << "dashi: window " << widget_ << ": its Metal host went away";
  frames_->OnHostDisconnected();
  if (manager_->clipboard()) {
    manager_->clipboard()->OnLinkGone(link_.get());
  }
  shown_at_ = base::TimeTicks();
  refresh_interval_ = base::TimeDelta();
  buttons_ = 0;
  scroll_rest_ = gfx::Vector2dF();
  SetActive(false);
}

void DashiWindow::OnHostMessage(const embed::HostMessage& message) {
  std::visit(absl::Overload{
                 [&](const embed::Configure& m) { OnConfigure(m); },
                 [&](const embed::Release& m) { frames_->OnRelease(m.buffer); },
                 [&](const embed::Pointer& m) { OnPointer(m); },
                 [&](const embed::Scroll& m) { OnScroll(m); },
                 [&](const embed::Focus& m) {
                   if (m.focused && manager_->clipboard()) {
                     manager_->clipboard()->OnLinkFocused(link_.get());
                   }
                   SetActive(m.focused);
                 },
                 [&](const embed::Presented& m) { OnPresented(m); },
                 [&](const embed::Key& m) { OnKey(m); },
                 [&](const embed::Modifiers& m) {
                   buffer_manager_->AddModifiers(m.fourcc, m.modifiers);
                 },
                 [&](const embed::Compose& m) {
                   if (input_method_) {
                     input_method_->Compose(m.text, m.cursor);
                   }
                 },
                 [&](const embed::Commit& m) {
                   if (input_method_) {
                     input_method_->Commit(m.text);
                   }
                 },
                 [&](const embed::Clipboard& m) {
                   if (manager_->clipboard()) {
                     manager_->clipboard()->OnHostClipboard(link_.get(), m);
                   }
                 },
                 [&](const embed::SelectionChanged& m) {
                   if (manager_->clipboard()) {
                     manager_->clipboard()->OnSelectionChanged(link_.get(), m);
                   }
                 },
             },
             message);
}

void DashiWindow::OnConfigure(const embed::Configure& configure) {
  if (configure.width == 0 || configure.height == 0 ||
      !std::isfinite(configure.scale) || configure.scale <= 0.f) {
    return;
  }
  if (configure.width != static_cast<uint32_t>(bounds_.width()) ||
      configure.height != static_cast<uint32_t>(bounds_.height()) ||
      configure.scale != scale_) {
    LOG(INFO) << "dashi: window " << widget_ << ": " << configure.width << "x"
              << configure.height << " px at " << configure.scale << "x";
  }
  if (configure.scale != scale_) {
    scale_ = configure.scale;
    // The screen's scale follows the window's; aura reads it from there.
    manager_->NotifyScaleChanged(this, scale_);
  }
  gfx::Rect bounds(static_cast<int>(configure.width),
                   static_cast<int>(configure.height));
  bool origin_changed = false;
  bounds_ = bounds;
  delegate_->OnBoundsChanged({origin_changed});
}

void DashiWindow::OnPointer(const embed::Pointer& pointer) {
  const gfx::PointF location(pointer.x * scale_, pointer.y * scale_);
  const int modifiers = ModifierFlags(pointer.modifiers);
  const base::TimeTicks now = base::TimeTicks::Now();
  switch (pointer.action) {
    case embed::PointerAction::kMove: {
      MouseEvent event(
          buttons_ ? EventType::kMouseDragged : EventType::kMouseMoved,
          location, location, now, modifiers | buttons_, 0);
      delegate_->DispatchEvent(&event);
      break;
    }
    case embed::PointerAction::kDown:
    case embed::PointerAction::kUp: {
      const int button = ButtonFlag(pointer.button);
      if (!button) {
        return;
      }
      const bool down = pointer.action == embed::PointerAction::kDown;
      if (down) {
        buttons_ |= button;
      }
      MouseEvent event(
          down ? EventType::kMousePressed : EventType::kMouseReleased, location,
          location, now, modifiers | buttons_, button);
      event.SetClickCount(std::max(1, static_cast<int>(pointer.clicks)));
      if (!down) {
        buttons_ &= ~button;
      }
      delegate_->DispatchEvent(&event);
      break;
    }
    case embed::PointerAction::kLeave: {
      MouseEvent event(EventType::kMouseExited, location, location, now,
                       modifiers | buttons_, 0);
      delegate_->DispatchEvent(&event);
      break;
    }
  }
}

void DashiWindow::OnScroll(const embed::Scroll& scroll) {
  if (!std::isfinite(scroll.x) || !std::isfinite(scroll.y) ||
      !std::isfinite(scroll.dx) || !std::isfinite(scroll.dy)) {
    return;
  }
  const gfx::Point location(base::saturated_cast<int>(scroll.x * scale_),
                            base::saturated_cast<int>(scroll.y * scale_));
  // The host's deltas are logical pixels, positive right and down (the way
  // the view moves); Chromium's wheel offset is logical pixels too, positive
  // up and left, and whole: the fractions wait for the next scroll.
  scroll_rest_ += gfx::Vector2dF(-scroll.dx, -scroll.dy);
  const gfx::Vector2d offset(base::saturated_cast<int>(scroll_rest_.x()),
                             base::saturated_cast<int>(scroll_rest_.y()));
  VLOG(1) << "dashi: window " << widget_ << ": scroll " << scroll.dx << ","
          << scroll.dy << " at " << location.ToString() << " -> "
          << offset.ToString();
  if (offset.IsZero()) {
    return;
  }
  scroll_rest_ -= gfx::Vector2dF(offset.x(), offset.y());
  MouseWheelEvent event(offset, location, location, base::TimeTicks::Now(),
                        ModifierFlags(scroll.modifiers), 0);
  delegate_->DispatchEvent(&event);
}

void DashiWindow::OnKey(const embed::Key& key) {
  // aura sends it on to the focused view, and the input method types its
  // character.
  KeyEvent event = KeyEventFromHost(key, ModifierFlags(key.modifiers),
                                    base::TimeTicks::Now());
  delegate_->DispatchEvent(&event);
}

void DashiWindow::SetActive(bool active) {
  if (active_ == active) {
    return;
  }
  active_ = active;
  delegate_->OnActivationChanged(active);
}

void DashiWindow::Show(bool inactive) {
  visible_ = true;
}

void DashiWindow::Hide() {
  visible_ = false;
}

void DashiWindow::Close() {
  delegate_->OnClosed();
}

bool DashiWindow::IsVisible() const {
  return visible_;
}

void DashiWindow::PrepareForShutdown() {}

void DashiWindow::SetBoundsInPixels(const gfx::Rect& bounds) {
  // The size is the Metal host's to choose; until a host says, take what
  // Chromium asks for so the first frames have a size.
  if (link_->is_connected()) {
    return;
  }
  bounds_ = gfx::Rect(bounds.size());
  delegate_->OnBoundsChanged({false});
}

gfx::Rect DashiWindow::GetBoundsInPixels() const {
  return bounds_;
}

void DashiWindow::SetBoundsInDIP(const gfx::Rect& bounds) {
  SetBoundsInPixels(delegate_->ConvertRectToPixels(bounds));
}

gfx::Rect DashiWindow::GetBoundsInDIP() const {
  return delegate_->ConvertRectToDIP(bounds_);
}

void DashiWindow::SetTitle(const std::u16string& title) {}
void DashiWindow::SetCapture() {}
void DashiWindow::ReleaseCapture() {}

bool DashiWindow::HasCapture() const {
  return false;
}

// The host decides the window's size whatever its state; the state is what
// Views asked for, told back at once (it checks right after asking).
void DashiWindow::SetFullscreen(bool fullscreen, int64_t target_display_id) {
  SetState(fullscreen ? PlatformWindowState::kFullScreen
                      : PlatformWindowState::kNormal);
}
void DashiWindow::Maximize() {
  SetState(PlatformWindowState::kMaximized);
}
void DashiWindow::Minimize() {
  SetState(PlatformWindowState::kMinimized);
}
void DashiWindow::Restore() {
  SetState(PlatformWindowState::kNormal);
}

void DashiWindow::SetState(PlatformWindowState state) {
  if (state == state_) {
    return;
  }
  VLOG(1) << "dashi: window " << widget_ << " state "
          << static_cast<int>(state_) << " -> " << static_cast<int>(state);
  const PlatformWindowState old_state = std::exchange(state_, state);
  delegate_->OnWindowStateChanged(old_state, state_);
}

PlatformWindowState DashiWindow::GetPlatformWindowState() const {
  return state_;
}

void DashiWindow::Activate() {
  SetActive(true);
}

void DashiWindow::Deactivate() {
  SetActive(false);
}

void DashiWindow::SetUseNativeFrame(bool use_native_frame) {}

bool DashiWindow::ShouldUseNativeFrame() const {
  return false;
}

// The cursor is the Metal host's (M1 sends it over the socket).
void DashiWindow::SetCursor(scoped_refptr<PlatformCursor> cursor) {
  scoped_refptr<BitmapCursor> bitmap = BitmapCursor::FromPlatformCursor(cursor);
  embed::Cursor shape =
      bitmap ? CursorShape(bitmap->type()) : embed::Cursor::kDefault;
  if (shape == cursor_) {
    return;
  }
  cursor_ = shape;
  if (link_->is_connected()) {
    link_->Send(embed::EncodeCursor(shape));
  }
}
void DashiWindow::MoveCursorTo(const gfx::Point& location) {}
void DashiWindow::ConfineCursorToBounds(const gfx::Rect& bounds) {}

void DashiWindow::SetRestoredBoundsInDIP(const gfx::Rect& bounds) {}

gfx::Rect DashiWindow::GetRestoredBoundsInDIP() const {
  return GetBoundsInDIP();
}

void DashiWindow::SetWindowIcons(const gfx::ImageSkia& window_icon,
                                 const gfx::ImageSkia& app_icon) {}

void DashiWindow::SizeConstraintsChanged() {}

}  // namespace ui
