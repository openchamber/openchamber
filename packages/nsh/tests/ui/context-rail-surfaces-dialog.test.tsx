import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { CONTEXT_SURFACES } from "@/lib/surfaces/registry";
import { dict as german } from "@/lib/i18n/messages/de";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import { t, template } from "../../src/lib/i18n";
import {
  CONTEXT_RAIL_DIALOG_UNIT as unit, CONTEXT_RAIL_SETTINGS_PREFIX,
  contextRailSurfacesDialogStates, defaultRailOrder,
} from "../../src/ui/context-rail-surfaces-dialog.states";
import interactions from "../../units/context-rail-surfaces-dialog/interactions.json";
import reactDark from "../../units/context-rail-surfaces-dialog/react.dark.layout.json";
import reactLight from "../../units/context-rail-surfaces-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

function labelFor(id: string, locale = "en") {
  if (id === "plugin:git-graph") return "Git graph";
  const surface = CONTEXT_SURFACES.find((item) => item.id === id);
  if (!surface) throw new Error(`Unknown surface: ${id}`);
  const key = surface.labelKey;
  return (locale === "de" ? german[key] : locale === "ar" ? arabic[key] : undefined) ?? template(key);
}
const row = (id: string, locale = "en") => `role:button[${labelFor(id, locale)}]`;
const handle = (id: string) => `role:button[${t("contextRail.configure.reorder", { label: labelFor(id) })}]`;
function selectorFor(id: string) {
  if (!id.startsWith(CONTEXT_RAIL_SETTINGS_PREFIX)) return `id:${id}`;
  const surface = id.slice(CONTEXT_RAIL_SETTINGS_PREFIX.length);
  if (surface.endsWith("-reorder-tooltip")) return `text:${t("contextRail.configure.reorder", { label: labelFor(surface.slice(0, -16)) })}`;
  if (surface.endsWith("-reorder")) return handle(surface.slice(0, -8));
  if (surface.endsWith("-checkbox")) return `role:checkbox[${labelFor(surface.slice(0, -9))}]`;
  return row(surface);
}
const movedContext = ["git", "pr", "walkthrough", "context", ...defaultRailOrder.slice(4)];

async function play(app: App, interaction: string, afterKey?: (key: string) => void) {
  const scenario = interactions.find(({ id }) => id === `${unit}-${interaction}`);
  if (!scenario) throw new Error(`Unknown interaction: ${interaction}`);
  for (const step of scenario.steps) {
    if ("press" in step && step.press) await app.press(selectorFor(step.press));
    if ("hover" in step && step.hover) await app.hover(selectorFor(step.hover));
    if ("key" in step && step.key) {
      await app.keyboard.press(step.key === "ArrowDown" ? "down" : step.key.toLowerCase());
      afterKey?.(step.key);
    }
    if ("waitFor" in step && step.waitFor) await app.waitFor(selectorFor(step.waitFor));
  }
}

function expectOrder(app: App, ids: readonly string[]) {
  const positions = ids.map((id) => app.layout(row(id))?.y);
  expect(positions.every((y, index) => y !== undefined && (index === 0 || y > (positions[index - 1] ?? Infinity)))).toBe(true);
}

describe("ContextRailSurfacesDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    const nodes: { testID: string; bounds: { height: number }; background: string | null; text?: string | null }[] = react.nodes;
    test(`matches the React reference's height, fill and text (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const id of [unit, `${unit}-header`, `${unit}-title`, `${unit}-description`, ...defaultRailOrder.map((id) => `${CONTEXT_RAIL_SETTINGS_PREFIX}${id}`)]) {
        expect(nodes.some((node) => node.testID === id)).toBe(true);
      }
      for (const expected of nodes) {
        const selector = selectorFor(expected.testID);
        expectReactBox({ id: expected.testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
          id: expected.testID, height: expected.bounds.height, fill: expected.background,
        });
      }
      expectReactTexts(app, nodes);
    });

    for (const state of contextRailSurfacesDialogStates) {
      test(`${state.id} exposes the expected panel, rows and footer (${scheme})`, async () => {
        const app = await openUnit(state.id, { colorScheme: scheme, width: state.width, height: state.height });
        if (!state.props.open) {
          expect(app.count(`id:${state.id}`)).toBe(0);
          expect(app.accessibility(`id:${state.id}-trigger`)?.role).toBe("button");
          return;
        }
        await app.waitFor(`id:${state.id}-title`);
        const popup = app.layout(`id:${state.id}`);
        expect((popup?.height ?? 0) > 0).toBe(true);
        expect(popup?.width).toBe(state.phone ? state.width : Math.min(448, state.width - 32));
        expectReactBox({ id: state.id, fill: app.viewStyle(`id:${state.id}`)?.backgroundColor ?? null }, {
          id: state.id, fill: nodes.find((node) => node.testID === unit)?.background,
        });
        const shown = defaultRailOrder.filter((id) => state.workflowsAvailable || id !== "workflows");
        if (!state.phone) {
          expect(app.count(`id:${state.id}-footer`)).toBe(state.hidden.length > 0 ? 1 : 0);
          expect(app.count(`id:${state.id}-warning`)).toBe(shown.every((id) => state.hidden.includes(id)) ? 1 : 0);
          for (const id of shown) expect(app.count(row(id, state.locale))).toBe(1);
        }
      });
    }
  }

  test("scrolls the phone sheet to Show all and restores the visibility of the last panel", async () => {
    const state = contextRailSurfacesDialogStates.find(({ phone }) => phone);
    if (!state) throw new Error("Missing phone fixture");
    const app = await openUnit(state.id, { platform: "ios", width: state.width, height: state.height });
    await app.scroll(`id:${state.id}`, 300);
    await app.press(`id:${state.id}-show-all`);
    expect(probeCount(app, "hidden:")).toBe(1);
    expect(app.accessibility(row("pages"))?.pressed).toBe("true");
  });

  test("shows the translated header and keeps the full extension name in the narrow frame", async () => {
    const narrow = contextRailSurfacesDialogStates.find(({ locale }) => locale === "de");
    if (!narrow) throw new Error("Missing narrow fixture");
    const app = await openUnit(narrow.id, { width: narrow.width, height: narrow.height });
    await app.waitFor(`id:${narrow.id}-title`);
    expect(app.accessibility("role:dialog")?.name).toBe("Leisten-Panels");
    expect(app.accessibility(`role:button[${narrow.guests[0]?.name}]`)?.name).toBe(narrow.guests[0]?.name);
    const rtl = await openUnit(`${unit}-rtl`);
    await rtl.waitFor(`id:${unit}-rtl-title`);
    expect(rtl.accessibility("role:dialog")?.name).toBe("لوحات الشريط");
    expect(rtl.accessibility(`id:${unit}-rtl-show-all`)?.name).toBe("إظهار الكل");
  });

  test("names the dialog, all handles and all visibility controls for accessibility", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility("role:dialog")?.name).toBe(t("contextRail.configure.dialogTitle"));
    expect(app.accessibility("role:dialog")?.description).toBe(t("contextRail.configure.dialogDescription"));
    expect(app.accessibility("id:context-rail-surfaces-dialog-title")?.role).toBe("header");
    expect(app.accessibility(`label:${t("dialog.common.actions.close")}`)?.role).toBe("button");
    for (const surface of CONTEXT_SURFACES) {
      const label = template(surface.labelKey);
      const drag = app.accessibility(handle(surface.id));
      expect({ role: drag?.role, name: drag?.name, disabled: drag?.disabled }).toEqual({
        role: "button", name: t("contextRail.configure.reorder", { label }), disabled: false,
      });
      const toggle = app.accessibility(row(surface.id));
      expect({ role: toggle?.role, name: toggle?.name, pressed: toggle?.pressed, disabled: toggle?.disabled }).toEqual({
        role: "button", name: label, pressed: "true", disabled: false,
      });
      expect(app.accessibility(`role:checkbox[${label}]`)?.checked).toBe("true");
    }
  });

  test("hides Workflows when the build does not have it", async () => {
    const app = await openUnit(unit);
    expect(app.count(row("workflows"))).toBe(1);
    const without = await openUnit(`${unit}-no-workflows`);
    expect(without.count(row("workflows"))).toBe(0);
    expect(without.count(handle("workflows"))).toBe(0);
  });

  test("pointer and keyboard toggles send one visibility change and expose Show all", async () => {
    for (const interaction of ["toggle", "keyboard-toggle"]) {
      const app = await openUnit(unit);
      await play(app, interaction);
      expect(probeCount(app, "visibility:context:false")).toBe(1);
      expect(probeCount(app, "visibility:context:true")).toBe(0);
      expect(app.accessibility(row("context"))?.pressed).toBe("false");
      expect(app.accessibility("role:button[Show all]")?.disabled).toBe(false);
      expect(probeCount(app, "reorder")).toBe(0);
      expect(probeCount(app, "close")).toBe(0);
    }
  });

  test("Show all clears the full hidden set, including ids unavailable in this build", async () => {
    for (const state of ["all-hidden", "unavailable-hidden"]) {
      const app = await openUnit(`${unit}-${state}`);
      if (state === "all-hidden") await play(app, "restored");
      else await app.press(`id:${unit}-${state}-show-all`);
      await app.waitFor(`id:${unit}-${state}-show-all`, { state: "gone" });
      expect(probeCount(app, "hidden:")).toBe(1);
      expect(probeCount(app, "reorder")).toBe(0);
      expect(app.accessibility(row("context"))?.pressed).toBe("true");
    }
  });

  test("reorders a hidden panel with the keyboard and keeps the order when restored and reopened", async () => {
    const app = await openUnit(`${unit}-partly-hidden`);
    await play(app, "keyboard-reordered");
    expectOrder(app, movedContext);
    expect(probeCount(app, "reorder")).toBe(1);
    expect(probeCount(app, `order:${movedContext.join(",")}`)).toBe(1);
    expect(app.accessibility(row("context"))?.pressed).toBe("false");
    await app.press(`id:${unit}-partly-hidden-show-all`);
    expect(probeCount(app, "hidden:")).toBe(1);
    expect(app.accessibility(row("context"))?.pressed).toBe("true");
    await app.keyboard.press("escape");
    await app.waitFor(`id:${unit}-partly-hidden`, { state: "gone" });
    await app.press(`id:${unit}-partly-hidden-trigger`);
    expectOrder(app, movedContext);
    expect(probeCount(app, "reorder")).toBe(1);
  });

  test("a mouse drag saves grouped order once, on drop, and leaves visibility alone", async () => {
    const app = await openUnit(unit);
    await app.dragAndHold(handle("context"), { x: 0, y: 64 }, { hold: 0 });
    expect(probeCount(app, "reorder")).toBe(0);
    await app.drop();
    expectOrder(app, movedContext);
    expect(probeCount(app, "reorder")).toBe(1);
    expect(probeCount(app, `order:${movedContext.join(",")}`)).toBe(1);
    for (const id of defaultRailOrder) expect(app.accessibility(row(id))?.pressed).toBe("true");
    expect(probeCount(app, "close")).toBe(0);
  });

  test("a touch move reorders only after the drag handle was held", async () => {
    const app = await openUnit(unit, { clock: {} });
    await app.touch([{ id: 1, actions: [
      { type: "down", target: handle("context") },
      { type: "move", position: { x: 16, y: 80 } },
      { type: "up" },
    ] }]);
    expectOrder(app, defaultRailOrder);
    expect(probeCount(app, "reorder")).toBe(0);
    await app.touch([{ id: 1, actions: [
      { type: "down", target: handle("context") },
      { type: "pause", duration: 220 },
      { type: "move", position: { x: 16, y: 80 } },
    ] }]);
    expect(probeCount(app, "reorder")).toBe(0);
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
    expectOrder(app, movedContext);
    expect(probeCount(app, `order:${movedContext.join(",")}`)).toBe(1);
    expect(probeCount(app, "reorder")).toBe(1);
  });

  test("Escape cancels a drag with no save and the next Escape dismisses once", async () => {
    const app = await openUnit(unit);
    await play(app, "drag-cancelled", (key) => {
      if (key === "Space" || key === "ArrowDown") {
        expect(app.accessibility(handle("context"))?.pressed).toBe("true");
        expect(probeCount(app, "reorder")).toBe(0);
      }
    });
    expectOrder(app, defaultRailOrder);
    expect(app.accessibility(handle("context"))?.pressed).not.toBe("true");
    expect(probeCount(app, "reorder")).toBe(0);
    expect(probeCount(app, "close")).toBe(0);
    const dismissed = await openUnit(unit);
    await play(dismissed, "escape-dismissed");
    await dismissed.waitFor(`id:${unit}`, { state: "gone" });
    expect(probeCount(dismissed, "reorder")).toBe(0);
    expect(probeCount(dismissed, "close")).toBe(1);
  });

  test("reorders the installed extension and retains the unavailable id in storage", async () => {
    const app = await openUnit(`${unit}-extension`);
    expectOrder(app, ["plugin:git-graph", ...defaultRailOrder]);
    expect(app.accessibility(row("plugin:git-graph"))?.name).toBe("Git graph");
    await play(app, "extension-reordered");
    const expected = [...defaultRailOrder.slice(0, 1), "plugin:git-graph", ...defaultRailOrder.slice(1)];
    expectOrder(app, expected);
    expect(probeCount(app, `order:${[...expected, "plugin:gone"].join(",")}`)).toBe(1);
    expect(probeCount(app, "reorder")).toBe(1);
  });

  test("shows the held state on a keyboard pickup and the label on pointer hover", async () => {
    const keyboard = await openUnit(unit);
    await play(keyboard, "keyboard-picked-up");
    expect(keyboard.accessibility(handle("context"))?.pressed).toBe("true");
    expect(probeCount(keyboard, "reorder")).toBe(0);
    const pointer = await openUnit(unit);
    await play(pointer, "handle-tooltip");
    await pointer.waitFor("text:Drag Context to reorder");
  });

  test("opens from its trigger and dismisses once from either close control", async () => {
    const closed = `${unit}-closed`;
    const app = await openUnit(closed);
    await play(app, "reopened");
    expect(probeCount(app, "open")).toBe(1);
    await app.press("label:Close");
    await app.waitFor(`id:${closed}`, { state: "gone" });
    expect(probeCount(app, "close")).toBe(1);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitFor(`id:${closed}`);
    expect(probeCount(app, "open")).toBe(2);
    await app.press(`id:${closed}-backdrop`, { position: { x: 8, y: 8 } });
    await app.waitFor(`id:${closed}`, { state: "gone" });
    expect(probeCount(app, "close")).toBe(2);
  });
});
