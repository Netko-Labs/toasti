import { dlopen } from "bun:ffi";

/** A second desktop launch should raise the existing window, even when minimized.
 * Match Sumi's window class as well as the title to avoid unrelated windows. */
export function activateToasti(): boolean {
  const user = dlopen("user32.dll", {
    FindWindowW: { args: ["ptr", "ptr"], returns: "ptr" },
    IsIconic: { args: ["ptr"], returns: "i32" },
    ShowWindowAsync: { args: ["ptr", "i32"], returns: "i32" },
    SetForegroundWindow: { args: ["ptr"], returns: "i32" },
  });
  try {
    const win = user.symbols;
    const window = win.FindWindowW(Buffer.from("Zed::Window\0", "utf16le"), Buffer.from("Toasti\0", "utf16le"));
    if (!window) return false;
    if (win.IsIconic(window)) win.ShowWindowAsync(window, 9); // SW_RESTORE
    win.SetForegroundWindow(window);
    return true;
  } finally {
    user.close();
  }
}
