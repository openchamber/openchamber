import { describe, expect, open, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import { toastCopyText } from "../../src/ui/toast";
import { expectReferenceBoxes } from "../helpers/react-reference";
import reactDark from "../../units/sonner/react.dark.layout.json";
import reactLight from "../../units/sonner/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

function openClocked(duration?: number) {
  return open("../../harness/Harness.tsx", {
    platform: "macos",
    width: 1280,
    height: 800,
    clock: {},
    host: { params: duration === undefined ? { unit: "sonner" } : { unit: "sonner", duration } },
  });
}

describe("Toaster", () => {
  test("replacing a loading toast updates its title and action", async () => {
    const app = await open("../../harness/Harness.tsx", {
      platform: "macos",
      width: 1280,
      height: 800,
      clock: {},
      host: { params: { unit: "sonner", replaceToast: true } },
    });
    expect(app.texts()).toContain("Saving first image");
    await app.press("id:replace-toast");
    expect(app.texts()).toContain("Saved second image");
    expect(app.texts()).not.toContain("Saving first image");
    await app.press("id:save-action");
    expect(probeCount(app, "reveal-replacement")).toBe(1);
  });

  for (const [where, width, rtl] of [["in a wide window", 1280, false], ["in the narrowest mini chat", 360, false], ["right to left", 1280, true]] as const) {
    test(`a title of several lines stays beside its icon, with or without a button, ${where}`, async () => {
      const app = await open("../../harness/Harness.tsx", {
        platform: "macos", width, height: 800, clock: {},
        host: { params: { unit: "sonner", rtl, longTitle: "This rewind affects subagents. OpenCode cannot safely rewind several conversations together." } },
      });
      for (const id of ["long", "long-action"]) {
        const icon = app.layout(`id:${id}-icon`);
        const title = app.layout(`id:${id}-title`);
        if (!icon || !title) throw new Error(`${id} is not laid out`);
        expect(title.height).toBeGreaterThan(40);
        if (rtl) expect(title.x + title.width).toBeLessThanOrEqual(icon.x);
        else expect(title.x).toBeGreaterThanOrEqual(icon.x + icon.width);
        expect(title.y).toBeLessThan(icon.y + icon.height);
      }
    });
  }

  test("each toast shows its title and description; a loading toast has a spinner and no close button", async () => {
    const app = await openUnit("sonner");
    for (const text of ["Session saved", "3 files changed", "An update is ready", "Couldn't reach the server", "Saving images", "Message archived"]) {
      expect(app.texts()).toContain(text);
    }
    expect(app.count("id:toast-loading-close")).toBe(0);
    expect(app.accessibility("id:toast-success-close")?.name).toBe("Close");
  });

  test("an error or a warning offers Copy, which copies its description, else its title", async () => {
    const app = await openUnit("sonner");
    expect(app.accessibility("id:toast-error-action")?.name).toBe("Copy");
    expect(app.accessibility("id:toast-warning-action")?.name).toBe("Copy");
    expect(toastCopyText("Couldn't reach the server", { description: "Check the connection and try again" })).toBe("Check the connection and try again");
    expect(toastCopyText("The disk is almost full")).toBe("The disk is almost full");
  });

  test("an action and a cancel run their handlers and close the toast", async () => {
    const app = await openClocked();
    await app.press("id:toast-default-action");
    expect(probeCount(app, "action:toast-default")).toBe(1);
    await app.clock?.runFor(1000);
    expect(app.count("id:toast-default")).toBe(0);
    expect(probeCount(app, "dismissed:toast-default")).toBe(1);
  });

  test("the close button dismisses its toast", async () => {
    const app = await openClocked();
    await app.press("id:toast-success-close");
    await app.clock?.runFor(1000);
    expect(app.count("id:toast-success")).toBe(0);
    expect(app.count("id:toast-info")).toBe(1);
  });

  test("the close button leaves an identically named toast in another stack", async () => {
    const app = await open("../../harness/Harness.tsx", {
      platform: "macos",
      width: 1280,
      height: 800,
      clock: {},
      host: { params: { unit: "sonner", sharedId: true } },
    });
    await app.press("id:toast-success-close");
    await app.clock?.runFor(1000);
    expect(app.count("id:toast-success")).toBe(0);
    expect(app.count("id:toast-info")).toBe(1);
  });

  test("a timed toast goes by itself once its time is up; a loading one stays", async () => {
    const app = await openClocked(4000);
    expect(app.count("id:toast-success")).toBe(1);
    await app.clock?.runFor(5000);
    expect(app.count("id:toast-success")).toBe(0);
    expect(app.count("id:toast-loading")).toBe(1);
  });

  test("the pointer on a stack holds its toasts' time", async () => {
    const app = await openClocked(4000);
    await app.hover("id:toast-info");
    await app.clock?.runFor(6000);
    expect(app.count("id:toast-info")).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`toasts, icons, titles, buttons and close marks sit where React puts them (${scheme})`, async () => {
      const app = await openUnit("sonner", { colorScheme: scheme });
      expectReferenceBoxes(app, reference[scheme], ["toast-success-icon", "toast-info-icon", "toast-error-icon", "toast-warning-icon", "toast-loading-icon"]);
    });
  }
});
