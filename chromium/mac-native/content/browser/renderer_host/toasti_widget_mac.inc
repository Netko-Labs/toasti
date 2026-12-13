// Copyright 2026 Netko Labs. MIT license.
// Included in render_widget_host_view_mac.mm.
#include "content/public/browser/toasti_mac.h"

#include "base/strings/utf_string_conversions.h"
#include "components/input/native_web_keyboard_event.h"
#include "third_party/blink/public/mojom/input/input_handler.mojom.h"
#include "ui/display/screen.h"
#include "ui/events/keycodes/dom/keycode_converter.h"

namespace content::toasti {
namespace {
LayerClient* client = nullptr;

std::string ReadString(const base::DictValue& data, std::string_view key) {
  const auto* value = data.FindString(key);
  return value ? *value : "";
}

void Focus(RenderWidgetHostViewMac* view, bool focused) {
  view->OnWindowIsKeyChanged(focused);
  view->OnFirstResponderChanged(focused);
}
}  // namespace

void SetClient(LayerClient* next) {
  client = next;
}

void Layout(RenderWidgetHostView* widget,
            gfx::Size size,
            float scale,
            bool focused) {
  // A detached Cocoa view has no NSWindow from which to get these events.
  // The Metal window supplies its size, device scale and keyboard focus.
  auto* view = static_cast<RenderWidgetHostViewMac*>(widget);
  auto* screen = display::Screen::Get();
  auto infos =
      screen->GetScreenInfosNearestDisplay(screen->GetPrimaryDisplay().id());
  infos.mutable_current().device_scale_factor = scale;
  view->OnScreenInfosChanged(infos);
  view->SetSize(size);
  view->OnBoundsInWindowChanged(gfx::Rect(size), true);
  view->OnWindowFrameInScreenChanged(gfx::Rect(size));
  Focus(view, focused);
}

void Input(RenderWidgetHostView* widget, const base::DictValue& data) {
  using Event = blink::WebInputEvent;
  using Type = Event::Type;
  auto* view = static_cast<RenderWidgetHostViewMac*>(widget);
  auto method = ReadString(data, "method");
  if (method == "focus") {
    Focus(view, data.FindBool("enabled").value_or(false));
    return;
  }

  int mask = data.FindInt("modifiers").value_or(0);
  int mods = 0;
  if (mask & 1)
    mods |= Event::kAltKey;
  if (mask & 2)
    mods |= Event::kControlKey;
  if (mask & 4)
    mods |= Event::kMetaKey;
  if (mask & 8)
    mods |= Event::kShiftKey;
  auto now = base::TimeTicks::Now();
  auto kind = ReadString(data, "type");
  if (method == "pointer") {
    auto x = data.FindDouble("x");
    auto y = data.FindDouble("y");
    if (!x || !y || !std::isfinite(*x) || !std::isfinite(*y))
      return;
    if (kind == "mouseWheel") {
      blink::WebMouseWheelEvent wheel(Type::kMouseWheel, mods, now);
      wheel.SetPositionInWidget(*x, *y);
      wheel.SetPositionInScreen(*x, *y);
      wheel.delta_x = -data.FindDouble("deltaX").value_or(0);
      wheel.delta_y = -data.FindDouble("deltaY").value_or(0);
      wheel.wheel_ticks_x = wheel.delta_x / 40;
      wheel.wheel_ticks_y = wheel.delta_y / 40;
      view->RouteOrProcessWheelEvent(wheel);
      return;
    }
    int buttons = data.FindInt("buttons").value_or(0);
    if (buttons & 1)
      mods |= Event::kLeftButtonDown;
    if (buttons & 2)
      mods |= Event::kRightButtonDown;
    if (buttons & 4)
      mods |= Event::kMiddleButtonDown;
    Type type = kind == "mousePressed"    ? Type::kMouseDown
                : kind == "mouseReleased" ? Type::kMouseUp
                : *x == -1 && *y == -1    ? Type::kMouseLeave
                                          : Type::kMouseMove;
    blink::WebMouseEvent event(type, mods, now);
    event.SetPositionInWidget(*x, *y);
    event.SetPositionInScreen(*x, *y);
    auto button = ReadString(data, "button");
    using Button = blink::WebMouseEvent::Button;
    event.button = button == "left"     ? Button::kLeft
                   : button == "right"  ? Button::kRight
                   : button == "middle" ? Button::kMiddle
                                        : Button::kNoButton;
    event.click_count = data.FindInt("clickCount").value_or(0);
    view->RouteOrProcessMouseEvent(event);
    return;
  }
  auto text = base::UTF8ToUTF16(ReadString(data, "text"));
  if (method == "insert") {
    view->ImeCommitText(text, gfx::Range::InvalidRange());
    return;
  }
  if (method == "compose") {
    int cursor = std::clamp(data.FindInt("selectionStart").value_or(0), 0,
                            static_cast<int>(text.size()));
    view->ImeSetComposition(text, {}, gfx::Range::InvalidRange(), cursor,
                            cursor);
    return;
  }
  if (method != "key")
    return;
  bool up = kind == "keyUp";
  if (data.FindBool("autoRepeat").value_or(false))
    mods |= Event::kIsAutoRepeat;
  input::NativeWebKeyboardEvent key(up ? Type::kKeyUp : Type::kRawKeyDown, mods,
                                    now);
  key.windows_key_code = data.FindInt("windowsVirtualKeyCode").value_or(0);
  key.dom_key =
      ui::KeycodeConverter::KeyStringToDomKey(ReadString(data, "key"));
  key.dom_code = static_cast<int>(
      ui::KeycodeConverter::CodeStringToDomCode(ReadString(data, "code")));
  if (text.size() <= std::size(key.text)) {
    base::span(key.text).copy_prefix_from(base::span(text));
    base::span(key.unmodified_text).copy_prefix_from(base::span(text));
  }
  std::vector<blink::mojom::EditCommandPtr> commands;
  if (!up && (mods & Event::kMetaKey)) {
    if (const auto* list = data.FindList("commands")) {
      for (const auto& item : *list) {
        if (!item.is_string())
          continue;
        const auto& name = item.GetString();
        if (name == "selectAll" || name == "copy" || name == "paste" ||
            name == "cut" || name == "undo" || name == "redo") {
          commands.push_back(blink::mojom::EditCommand::New(name, ""));
        }
      }
    }
  }
  view->BeginKeyboardEvent();
  view->ForwardKeyboardEventWithCommands(key, ui::LatencyInfo(),
                                         std::move(commands));
  if (!up && !text.empty()) {
    key.SetType(Type::kChar);
    view->ForwardKeyboardEvent(key, ui::LatencyInfo());
  }
  view->EndKeyboardEvent();
}
}  // namespace content::toasti
