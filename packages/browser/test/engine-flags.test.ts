import { describe, expect, test } from "bun:test";
import { DISABLED_BLINK_FEATURES, DISABLED_FEATURES, SWITCHES } from "../src/bridge/engine.ts";

describe("Chrome's flags", () => {
  test("no Gemini, no search warm-up, and no Views dialog before plain-HTTP sites", () => {
    expect(DISABLED_FEATURES).toEqual(expect.arrayContaining(["Prewarm", "Glic", "ApiGlicPrivate"]));
    // Its Views dialog is never shown, so http:// sites stayed blank; the full-page warning shows instead.
    expect(DISABLED_FEATURES).toContain("HttpsFirstDialogUi");
  });

  test("pages don't see an automated browser because of the agents' DevTools pipe", () => {
    // --remote-debugging-pipe turns on AutomationControlled: navigator.webdriver was true in every tab.
    expect(DISABLED_BLINK_FEATURES).toContain("AutomationControlled");
    // A page's Picture-in-Picture window would be a Chrome window no Metal host shows.
    expect(DISABLED_BLINK_FEATURES).toContain("DocumentPictureInPictureAPI");
  });

  test("Save Page As suggests one MHTML file, as saving without asking does", () => {
    expect(SWITCHES).toContain("--save-page-as-mhtml");
  });
});
