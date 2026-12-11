import { describe, expect, test } from "bun:test";
import { DISABLED_FEATURES } from "../src/bridge/engine.ts";

describe("Chrome's flags", () => {
  test("no Gemini, no search warm-up, and no Views dialog before plain-HTTP sites", () => {
    expect(DISABLED_FEATURES).toEqual(expect.arrayContaining(["Prewarm", "Glic", "ApiGlicPrivate"]));
    // Its Views dialog is never shown, so http:// sites stayed blank; the full-page warning shows instead.
    expect(DISABLED_FEATURES).toContain("HttpsFirstDialogUi");
  });
});
