/**
 * macOS gives an app's one place to the process with its window: Metal's host. This process, which
 * starts Chromium, is then no app to macOS. 1Password looks there for the browser it was told to
 * trust and found none (docs/browser.md, "Extensions on the Mac").
 */
import { dlopen } from "bun:ffi";

const HI_SERVICES = "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices";
/** A ProcessSerialNumber: high half, then `kCurrentProcess`. */
const THIS_PROCESS = [0, 2] as const;
const TO_BACKGROUND_APPLICATION = 2;

/**
 * Gives this process a place of its own, out of the Dock. False outside an app bundle, or off macOS.
 *
 * Call it before the host starts: opening or quitting Toasti goes to the process that came last.
 */
export function registerMainProcess(): boolean {
  if (process.platform !== "darwin") return false;
  const services = dlopen(HI_SERVICES, { TransformProcessType: { args: ["ptr", "u32"], returns: "i32" } });
  try {
    return services.symbols.TransformProcessType(new Uint32Array(THIS_PROCESS), TO_BACKGROUND_APPLICATION) === 0;
  } finally {
    services.close();
  }
}
