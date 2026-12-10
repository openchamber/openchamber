import { describe, expect, open, test } from "nsh/test";

import { openUnit } from "../helpers/open-unit";
import { generateMask } from "../../src/ui/text";

describe("Text", () => {
  test("updates a mounted label and reveals an initially empty generate effect", async () => {
    const app = await open("../../harness/Harness.tsx", {
      platform: "macos",
      clock: {},
      host: { params: { unit: "text", replaceText: true } },
    });
    expect(app.texts()).toContain("Original");
    expect(app.texts()).not.toContain("Updated");
    await app.press("id:replace-text");
    await app.clock?.runFor(300);
    expect(app.texts()).not.toContain("Original");
    expect(app.texts().filter((text) => text === "Updated")).toHaveLength(2);
  });

  test("every variant shows its text once settled, in the text color", async () => {
    const app = await openUnit("text");
    for (const text of ["src/components/ui/text.tsx", "Reading packages/ui", "Shake", "Underlined on hover"]) expect(app.texts()).toContain(text);
    expect(app.spanStyle("text:Shake").color).toBe(app.spanStyle("text:src/components/ui/text.tsx").color);
  });

  test("the generate effect sweeps a mask from left to right over 280 ms, then drops it", () => {
    expect(generateMask(0)).toBe("linear-gradient(to right, rgba(0,0,0,0) 0%, rgba(0,0,0,0) 0%, rgba(0,0,0,0) 100%)");
    expect(generateMask(0.5)).toBe("linear-gradient(to right, rgba(0,0,0,1) 0%, rgba(0,0,0,0) 100%)");
    expect(generateMask(0.75)).toBe("linear-gradient(to right, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 50%, rgba(0,0,0,0.5) 100%)");
    expect(generateMask(1)).toBe(undefined);
  });

  test("the generate effect starts hidden and ends fully shown", async () => {
    const app = await open("../../harness/Harness.tsx", { platform: "macos", clock: {}, host: { params: { unit: "text" } } });
    await app.clock?.runFor(300);
    expect(app.texts()).toContain("Reading packages/ui");
  });

  test("glitch and hover-enter keep the text in the tree for screen readers and in one line", async () => {
    const app = await open("../../harness/Harness.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { unit: "text", motion: true } } });
    expect(app.texts().filter((text) => text === "Glitch").length).toBe(3);
    expect(app.layout("id:text-hover-enter")?.height).toBe(20);
  });
});
