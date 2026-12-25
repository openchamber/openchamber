import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { AccessibilityNode, App } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/dialog/react.dark.layout.json";
import reactLight from "../../units/dialog/react.light.layout.json";
import fullDark from "../../units/dialog-full/react.dark.layout.json";
import fullLight from "../../units/dialog-full/react.light.layout.json";

const reference = {
  dialog: { light: reactLight, dark: reactDark },
  "dialog-full": { light: fullLight, dark: fullDark },
};

const BOXES = ["dialog-backdrop", "dialog-popup", "dialog-header", "dialog-field", "dialog-footer"];

function names(node: AccessibilityNode | null): string[] {
  if (!node) return [];
  return [node.name, ...node.children.flatMap((child) => names(child))];
}

function shows(app: App, id: string) {
  return app.count(`id:${id}`) > 0 && app.shows(`id:${id}`);
}

describe("Dialog", () => {
  test("is a dialog named by its title and described by its description", async () => {
    const app = await openUnit("dialog");
    const dialog = app.accessibility("role:dialog");
    expect(dialog?.name).toBe("Rename session");
    expect(dialog?.description).toBe("Give this session a name you will find later.");
    expect(app.accessibility("id:dialog-title")?.role).toBe("header");
  });

  test("hides the screen behind it from assistive technologies while open", async () => {
    const app = await openUnit("dialog");
    expect(names(app.accessibility())).not.toContain("Rename");
    await app.press("label:Close");
    expect(names(app.accessibility())).toContain("Rename");
  });

  test("the first text field takes the keyboard as it opens", async () => {
    const app = await openUnit("dialog");
    await app.keyboard.press("x");
    expect(app.value("label:Session name")).toBe("x");
  });

  test("Escape closes it and reports the change", async () => {
    const app = await openUnit("dialog-full");
    await app.keyboard.press("escape");
    expect(shows(app, "dialog-popup")).toBe(false);
    expect(probeCount(app, "close:dialog-full")).toBe(1);
  });

  test("one Escape closes the dialog while its text field has focus", async () => {
    const app = await openUnit("dialog");
    await app.type("label:Session name", "draft");
    expect(app.value("label:Session name")).toBe("draft");
    await app.keyboard.press("escape");
    await app.waitFor("id:dialog-popup", { state: "gone" });
    expect(probeCount(app, "cancel:dialog")).toBe(1);
    expect(probeCount(app, "close:dialog")).toBe(1);
  });

  test("a focused field dismisses its own suggestions before the dialog", async () => {
    const app = await openUnit("dialog", {}, { suggestions: "true" });
    await app.type("label:Session name", "draft");
    expect(app.shows("text:Suggested session name")).toBe(true);
    await app.keyboard.press("escape");
    expect(app.shows("text:Suggested session name")).toBe(false);
    expect(shows(app, "dialog-popup")).toBe(true);
    await app.keyboard.press("escape");
    await app.waitFor("id:dialog-popup", { state: "gone" });
  });

  test("Escape during IME composition leaves the dialog open", async () => {
    const app = await openUnit("dialog");
    await app.compose("label:Session name", "あ");
    await app.keyboard.press("escape");
    expect(shows(app, "dialog-popup")).toBe(true);
    expect(probeCount(app, "cancel:dialog")).toBe(0);
    await app.compose("label:Session name", "");
  });

  test("a focused field respects closeOnEscape=false", async () => {
    const app = await openUnit("dialog", {}, { closeOnEscape: "false" });
    await app.type("label:Session name", "draft");
    await app.keyboard.press("escape");
    expect(shows(app, "dialog-popup")).toBe(true);
    expect(probeCount(app, "cancel:dialog")).toBe(1);
    expect(probeCount(app, "close:dialog")).toBe(0);
  });

  test("a press on the backdrop closes it", async () => {
    const app = await openUnit("dialog");
    await app.press("id:dialog-backdrop", { position: { x: 8, y: 8 } });
    expect(shows(app, "dialog-popup")).toBe(false);
    expect(probeCount(app, "close:dialog")).toBe(1);
  });

  test("the close button closes it, and the trigger opens it again", async () => {
    const app = await openUnit("dialog");
    expect(app.accessibility("label:Close")?.role).toBe("button");
    await app.press("label:Close");
    expect(shows(app, "dialog-popup")).toBe(false);
    await app.press("id:dialog-trigger");
    expect(shows(app, "dialog-popup")).toBe(true);
    expect(probeCount(app, "open:dialog")).toBe(1);
  });

  test("without showCloseButton there is no close button", async () => {
    const app = await openUnit("dialog-full");
    expect(app.count("label:Close")).toBe(0);
  });

  for (const unit of ["dialog", "dialog-rtl"] as const) {
    test(`the close button sits 10 pt in from the popup's top end (${unit})`, async () => {
      const app = await openUnit(unit);
      const popup = app.layout("id:dialog-popup");
      const close = app.layout("label:Close");
      expect({ y: close?.y, width: close?.width, height: close?.height }).toEqual({ y: (popup?.y ?? 0) + 10, width: 28, height: 28 });
      const end =
        unit === "dialog-rtl" ? (close?.x ?? 0) - (popup?.x ?? 0) : (popup?.x ?? 0) + (popup?.width ?? 0) - (close?.x ?? 0) - 28;
      expect(end).toBe(10);
    });
  }

  test("right to left, the footer's buttons line up from the start", async () => {
    const app = await openUnit("dialog-rtl");
    const footer = app.layout("id:dialog-footer");
    const save = app.layout("id:dialog-confirm");
    const cancel = app.layout("id:dialog-cancel");
    expect(save?.x).toBe(footer?.x);
    expect((cancel?.x ?? 0) > (save?.x ?? 0)).toBe(true);
  });

  for (const { name, options, sheet } of [
    { name: "a phone", options: { platform: "ios", width: 390, height: 844 }, sheet: true },
    { name: "a phone on its side", options: { platform: "ios", width: 844, height: 390 }, sheet: true },
    { name: "a tablet", options: { platform: "ios", width: 820, height: 1180 }, sheet: false },
    { name: "a narrow desktop window", options: { platform: "macos", width: 390, height: 844 }, sheet: false },
  ] as const) {
    test(`without a sheet flag ${name} shows a ${sheet ? "bottom sheet" : "centred dialog"}`, async () => {
      const app = await openUnit("dialog", options);
      const box = app.layout("id:dialog-popup");
      const bottom = (box?.y ?? 0) + (box?.height ?? 0);
      if (sheet) expect(bottom).toBe(options.height);
      else expect(bottom).toBeLessThan(options.height - 16);
    });
  }

  test("on a phone the sheet form rests on the bottom edge, full width", async () => {
    const app = await openUnit("dialog-sheet", { width: 390, height: 844 });
    const popup = app.layout("id:dialog-popup");
    expect({ x: popup?.x, width: popup?.width, bottom: (popup?.y ?? 0) + (popup?.height ?? 0) }).toEqual({ x: 0, width: 390, bottom: 844 });
    const footer = app.layout("id:dialog-footer");
    const cancel = app.layout("id:dialog-cancel");
    const save = app.layout("id:dialog-confirm");
    expect(cancel?.y).toBe(save?.y);
    expect((save?.x ?? 0) + (save?.width ?? 0)).toBe((footer?.x ?? 0) + (footer?.width ?? 0));
  });

  for (const unit of ["dialog", "dialog-full"] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`${unit}: every part has the React size and fill (${scheme})`, async () => {
        const app = await openUnit(unit, { colorScheme: scheme, width: 640, height: 480 });
        for (const node of reference[unit][scheme].nodes) {
          const layout = app.layout(`id:${node.testID}`);
          const sized = BOXES.includes(node.testID);
          expectReactBox({ id: node.testID, height: layout?.height, width: sized ? layout?.width : null }, {
            id: node.testID,
            height: node.bounds.height,
            width: sized ? node.bounds.width : null,
          });
          const style = app.viewStyle(`id:${node.testID}`);
          expectReactBox({ id: node.testID, fill: style?.backgroundColor ?? null }, { id: node.testID, fill: node.background });
        }
      });
    }
  }

  describe("focus as it opens and closes, as React's dialog", () => {
    const openFocus = () => openUnit("dialog", {}, { focus: "true" });

    test("a dialog over a focused field takes the focus, so Escape closes it", async () => {
      const app = await openFocus();
      await app.type("id:focus-outside", "draft");
      await app.press("id:focus-open-confirm");
      await app.waitFor("id:focus-confirm");
      await app.waitUntil(() => probeCount(app, "focus:outside-blur") === 1);
      await app.keyboard.press("escape");
      await app.waitFor("id:focus-confirm", { state: "gone" });
      expect(app.value("id:focus-outside")).toBe("draft");
    });

    test("a dialog with a text field focuses the field, not the button before it", async () => {
      const app = await openFocus();
      await app.press("id:focus-open-form");
      await app.waitFor("id:focus-form");
      await app.wait(50);
      await app.keyboard.press("x");
      expect(app.value("id:focus-form-name")).toBe("x");
      expect(probeCount(app, "focus:help")).toBe(0);
    });

    test("a confirmation dialog focuses its box, no button: Space and Return press nothing", async () => {
      const app = await openFocus();
      await app.type("id:focus-outside", "draft");
      await app.press("id:focus-open-confirm");
      await app.waitFor("id:focus-confirm");
      // The focus left the field for the dialog, and no button has it.
      await app.waitUntil(() => probeCount(app, "focus:outside-blur") === 1);
      await app.keyboard.press("space");
      await app.keyboard.press("enter");
      expect(probeCount(app, "focus:cancel")).toBe(0);
      expect(probeCount(app, "focus:delete")).toBe(0);
      expect(shows(app, "focus-confirm")).toBe(true);
    });

    test("closing gives the focus back to the trigger that opened it", async () => {
      const app = await openFocus();
      await app.press("id:focus-trigger");
      await app.waitFor("id:focus-triggered");
      await app.keyboard.press("escape");
      await app.waitFor("id:focus-triggered", { state: "gone" });
      await app.wait(50);
      // The trigger has the focus: Space presses it and the dialog opens again.
      await app.keyboard.press("space");
      await app.waitUntil(() => probeCount(app, "focus:trigger-open") === 2);
    });
  });
});
