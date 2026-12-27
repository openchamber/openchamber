import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { OPEN_CODE_TRUST_DIALOG_UNIT, openCodeTrustDialogState, openCodeTrustDialogStates } from "../../src/ui/open-code-trust-dialog.states";
import interactions from "../../units/open-code-trust-dialog/interactions.json";
import reactDark from "../../units/open-code-trust-dialog/react.dark.layout.json";
import reactLight from "../../units/open-code-trust-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import type { ReferenceNode } from "../helpers/reference-a";
import theme from "../../theme/themes/openchamber.theme.json";

type LayoutNode = ReferenceNode & { text?: string };

const base = openCodeTrustDialogStates[0].id;
// "Not this time" has the focus, whose fill is a gradient of this color over the button's own, and viewStyle reads only the latter.
const focusFill = (scheme: "light" | "dark") => theme.cssVars[scheme]["interactive-hover"];
const underFocus = (color: string | null | undefined, scheme: "light" | "dark") => {
  const focus = focusFill(scheme);
  if (!color) return focus;
  expectReactBox({ fill: color }, { fill: focus });
  const alpha = Number.parseInt(focus.slice(7), 16);
  return `${focus.slice(0, 7)}${Math.round(2 * alpha - alpha * alpha / 255).toString(16).padStart(2, "0")}`;
};
const selector = (id: string) => `id:${id}`;
const open = async (id = base, colorScheme: "light" | "dark" = "light") => {
  const { props, width, height } = openCodeTrustDialogState(id);
  const app = await openUnit(OPEN_CODE_TRUST_DIALOG_UNIT, { width, height, colorScheme }, { state: id });
  if (props.request) await app.waitFor(selector(id));
  return app;
};

const closesWith = async (app: App, id: string, choice: "skip" | "trust") => {
  await app.waitFor(selector(id), { state: "gone" });
  expect(probeCount(app, choice)).toBe(1);
  expect(probeCount(app, choice === "skip" ? "trust" : "skip")).toBe(0);
};

describe("OpenCodeTrustDialog", () => {
  test("stays closed without a request; an empty assessment still asks for a choice", async () => {
    const closed = await open(`${OPEN_CODE_TRUST_DIALOG_UNIT}-closed`);
    expect(closed.accessibility("role:dialog")).toBeNull();
    const id = `${OPEN_CODE_TRUST_DIALOG_UNIT}-empty`;
    const app = await open(id);
    for (const group of ["plugins", "commands", "values", "permissions"]) expect(app.count(selector(`${id}-${group}`))).toBe(0);
    expect(app.shows(selector(`${id}-paused`))).toBe(true);
    expect(app.enabled(selector(`${id}-trust`))).toBe(true);
  });

  test("names and describes the modal and labels all three controls", async () => {
    const app = await open();
    const dialog = app.accessibility("role:dialog");
    expect(dialog?.name).toBe("Trust the OpenCode configuration in this folder?");
    expect(dialog?.description ?? "").toContain("/projects/atlas");
    expect(app.accessibility(selector(`${base}-title`))?.role).toBe("header");
    for (const [part, name] of [["skip", "Not this time"], ["trust", "Trust and open"]] as const) {
      const button = app.accessibility(selector(`${base}-${part}`));
      expect(button?.role).toBe("button");
      expect(button?.name).toBe(name);
    }
    expect(app.accessibility("label:Close")?.role).toBe("button");
    expect(app.accessibility(selector(`${base}-close`))?.name).toBe("Close");
  });

  test("closing with the cross or by pressing outside skips the folder", async () => {
    const cross = await open();
    await cross.press("label:Close");
    await closesWith(cross, base, "skip");

    const backdrop = await open();
    await backdrop.press(selector(`${base}-backdrop`), { position: { x: 8, y: 8 } });
    await closesWith(backdrop, base, "skip");
  });

  test("lists the assessed items, and scrolls within 40% of the window", async () => {
    const id = `${OPEN_CODE_TRUST_DIALOG_UNIT}-all-items`;
    const app = await open(id);
    for (const label of [
      "workspace-tools",
      "/projects/atlas/.opencode/plugins/local.ts",
      "notes-tools@1.2.3 (npm package)",
      "/projects/atlas/opencode.json: a configuration file OpenChamber can't read",
    ]) expect(app.texts()).toContain(label);
    const scroll = selector(`${id}-scroll`);
    expect(app.layout(scroll)?.height).toBe(320);
    const paused = selector(`${id}-paused`);
    const before = app.layout(paused)?.y ?? 0;
    await app.scroll(paused, 400);
    expect(app.layout(paused)?.y ?? 0).toBeLessThan(before);
    expect(app.texts().join("\n")).toContain("Agent review");
  });

  test("wraps the long translated copy in the narrow frame and mirrors the Arabic footer", async () => {
    const narrow = `${OPEN_CODE_TRUST_DIALOG_UNIT}-narrow`;
    const narrowApp = await open(narrow);
    const description = narrowApp.layout(selector(`${narrow}-description`));
    expect((description?.height ?? 0) > 18).toBe(true);
    expect(narrowApp.layout(selector(narrow))?.width).toBe(358);
    expect(narrowApp.texts().join("\n")).toContain("OpenCode");

    const rtl = `${OPEN_CODE_TRUST_DIALOG_UNIT}-rtl`;
    const rtlApp = await open(rtl);
    expect(rtlApp.accessibility("role:dialog")?.name).toMatch(/[\u0600-\u06ff]/);
    expect(rtlApp.accessibility(selector(`${rtl}-close`))?.name).toBe("إغلاق");
    const skip = rtlApp.layout(selector(`${rtl}-skip`));
    const trust = rtlApp.layout(selector(`${rtl}-trust`));
    expect((skip?.x ?? 0) > (trust?.x ?? 0)).toBe(true);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await open(from);
      for (const step of steps) {
        if ("press" in step && step.press !== undefined) await app.press(selector(step.press));
        if ("hover" in step) await app.hover(selector(step.hover));
        if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(selector(step.waitFor));
      }

      const skip = selector(`${from}-skip`);
      const trust = selector(`${from}-trust`);
      if (id.endsWith("hover-skip") || id.endsWith("hover-trust")) {
        const target = id.endsWith("hover-skip") ? skip : trust;
        const reference = reactLight.nodes.find((node: LayoutNode) => selector(node.testID) === target);
        const hover = app.viewStyle(target)?.backgroundColor;
        expectReactBox({ id: target, hover: target === skip ? underFocus(hover, "light") : hover ?? null }, {
          id: target, hover: reference?.states?.hover?.background ?? null,
        });
        expect(probeCount(app, "skip") + probeCount(app, "trust")).toBe(0);
        await app.keyboard.press("return");
        await closesWith(app, from, "skip");
      } else if (id.endsWith("-saving")) {
        for (const button of [skip, trust]) {
          expect(app.enabled(button)).toBe(false);
          await expect(app.press(button)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
        }
        await app.press("label:Close");
        await app.press(selector(`${from}-backdrop`), { position: { x: 8, y: 8 } });
        expect(app.shows(selector(from))).toBe(true);
        expect(probeCount(app, "trust")).toBe(1);
        expect(probeCount(app, "skip")).toBe(0);
      } else if (id.endsWith("-save-failed") || id.endsWith("-request-changed")) {
        expect(app.shows(selector(from))).toBe(true);
        expect(probeCount(app, "trust")).toBe(1);
        await app.waitUntil(() => app.enabled(trust) && app.enabled(skip));
        if (id.endsWith("-save-failed")) {
          expect(app.texts()).toContain("Couldn't save your answer. Try again.");
        } else {
          expect(app.texts()).toContain("File /projects/atlas/notes/settings.json");
          expect(app.count(selector(`${from}-plugins`))).toBe(0);
          expect(probeCount(app, "trust:NOTES_HOME,/projects/atlas/notes/settings.json")).toBe(0);
        }
        await app.press(trust);
        await app.waitFor(selector(from), { state: "gone" });
        expect(probeCount(app, "trust")).toBe(2);
        expect(probeCount(app, "skip")).toBe(0);
        if (id.endsWith("-request-changed")) expect(probeCount(app, "trust:NOTES_HOME,/projects/atlas/notes/settings.json")).toBe(1);
      } else {
        await closesWith(app, from, id.endsWith("-trust") || id.endsWith("-trust-pressed") ? "trust" : "skip");
      }
    });
  }

  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the React heights, fills and texts (${scheme})`, async () => {
      const nodes: LayoutNode[] = reference.nodes;
      for (const id of [base, ...["header", "description", "close", "skip", "trust"].map((part) => `${base}-${part}`)]) {
        expect(nodes.some((node) => node.testID === id)).toBe(true);
      }
      for (const { id } of openCodeTrustDialogStates) {
        const expected = nodes.filter((node) => node.testID === id || node.testID.startsWith(`${id}-`));
        if (expected.length === 0) continue;
        const app = await open(id, scheme);
        const texts = app.texts();
        for (const node of expected) {
          const target = selector(node.testID);
          const fill = app.viewStyle(target)?.backgroundColor;
          expectReactBox({ id: node.testID, height: app.layout(target)?.height, fill: node.testID === `${base}-skip` ? underFocus(fill, scheme) : fill ?? null }, {
            id: node.testID, height: node.bounds.height, fill: node.background,
          });
          if (node.text && node.testID !== id) expect(texts).toContain(node.text);
        }
      }
    });
  }
});
