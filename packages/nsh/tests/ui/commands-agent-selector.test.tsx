import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { agentSelectorPrefix as unit, agentSelectorStates, deviceSwitchID } from "../../src/ui/commands-agent-selector.states";
import interactions from "../../units/commands-agent-selector/interactions.json";
import reactDark from "../../units/commands-agent-selector/react.dark.layout.json";
import reactLight from "../../units/commands-agent-selector/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const base = `${unit}-base`;
const mobile = `${unit}-mobile-base`;
const id = (name: string) => `id:${name}`;
const row = (frame: string, name: string) => id(`${frame}-${name ? `agent-${name}` : "none"}`);
const fill = (app: App, name: string) => app.viewStyle(id(name))?.backgroundColor ?? null;
const label = (app: App, name: string) => app.accessibility(id(name))?.name;
const picked = (app: App, frame: string, name: string) => probeCount(app, `${frame}:onChange:${name}`);

const reference = { light: reactLight, dark: reactDark };
function nativeKey(key: string) {
  return key === "ArrowDown" ? "down" : key.toLowerCase();
}

describe("Commands AgentSelector", () => {
  for (const scheme of ["light", "dark"] as const) {
    const react = reference[scheme];
    test(`matches React's trigger heights and fills in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const state of agentSelectorStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === state.id);
        if (!expected) {
          expect(app.count(id(state.id))).toBe(0);
          continue;
        }
        expectReactBox({ state: state.id, height: app.layout(id(state.id))?.height, fill: fill(app, state.id) }, {
          state: state.id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows the same text as React", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  for (const interaction of interactions) {
    test(`plays ${interaction.id}`, async () => {
      const app = await openUnit(unit);
      for (const step of interaction.steps) {
        if ("press" in step && step.press !== undefined) await app.press(id(step.press));
        if ("hover" in step && step.hover !== undefined) await app.hover(id(step.hover));
        if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(id(step.waitFor));
        if ("key" in step && step.key !== undefined) await app.keyboard.press(nativeKey(step.key));
      }
      switch (interaction.id) {
        case `${unit}-trigger-hover`: {
          const trigger = reactLight.nodes.find((node: { testID: string | null }) => node.testID === base);
          expectReactBox({ id: base, hover: fill(app, base) }, { id: base, hover: trigger?.states.hover.background });
          expect(app.shows(row(base, ""))).toBe(false);
          break;
        }
        case `${unit}-pointer-open`:
          expect(app.accessibility(id(base))?.expanded).toBe(true);
          expect(app.accessibility(row(base, ""))).toMatchObject({ role: "menuitem", name: "Not selected" });
          expect(app.accessibility(row(base, "build"))).toMatchObject({ role: "menuitem", name: "Build" });
          expect(app.accessibility(row(base, "plan"))).toMatchObject({ role: "menuitem", name: "Plan" });
          expect(app.shows(row(base, "internal"))).toBe(false);
          expect(app.shows(row(base, "legacy-internal"))).toBe(false);
          break;
        case `${unit}-pointer-highlight`:
        case `${unit}-keyboard-highlight`: {
          const highlighted = interaction.id.endsWith("pointer-highlight") ? "plan" : "build";
          expect(app.viewStyle(row(base, highlighted))?.backgroundColor).toBeTruthy();
          break;
        }
        case `${unit}-pointer-choose`:
        case `${unit}-keyboard-choose`:
          await app.waitFor(row(base, ""), { state: "gone" });
          expect(label(app, base)).toBe("Plan");
          expect(picked(app, base, "plan")).toBe(1);
          break;
        case `${unit}-pointer-clear`:
          await app.waitFor(row(base, ""), { state: "gone" });
          expect(label(app, base)).toBe("Not selected");
          expect(picked(app, base, "")).toBe(1);
          break;
        case `${unit}-keyboard-dismiss`:
          await app.waitFor(row(base, ""), { state: "gone" });
          expect(label(app, base)).toBe("Build");
          expect(picked(app, base, "")).toBe(0);
          expect(picked(app, base, "build")).toBe(0);
          await app.keyboard.press("enter");
          await app.waitFor(row(base, ""));
          break;
        case `${unit}-empty-menu`:
          expect(app.shows(row(`${unit}-empty`, "build"))).toBe(false);
          break;
        case `${unit}-filtered-menu`:
          expect(label(app, `${unit}-filtered`)).toBe("Plan");
          expect(app.shows(row(`${unit}-filtered`, "plan"))).toBe(false);
          expect(app.shows(row(`${unit}-filtered`, "internal"))).toBe(false);
          break;
        case `${unit}-rtl-menu`:
          expect(app.accessibility(row(`${unit}-rtl`, "build"))?.name).toBe("مراجعة تغييرات المشروع");
          break;
        case `${unit}-mobile-press-open`:
          expect(app.accessibility(id("panel-title"))).toMatchObject({ role: "header", name: "Select agent" });
          expect(app.accessibility(id("panel-close"))).toMatchObject({ role: "button", name: "Close" });
          expect(app.accessibility(row(mobile, ""))).toMatchObject({ role: "button", name: "Not selected" });
          expect(app.accessibility(row(mobile, "build"))).toMatchObject({ role: "button", name: "Build" });
          expect(app.accessibility(row(mobile, "plan"))).toMatchObject({ role: "button", name: "Plan" });
          expect(app.shows(row(mobile, "internal"))).toBe(false);
          expect(app.shows(row(mobile, "legacy-internal"))).toBe(false);
          break;
        case `${unit}-mobile-choose`:
          await app.waitFor(id("panel-close"), { state: "gone" });
          expect(label(app, mobile)).toBe("Plan");
          expect(picked(app, mobile, "plan")).toBe(1);
          break;
        case `${unit}-mobile-clear`:
          await app.waitFor(id("panel-close"), { state: "gone" });
          expect(label(app, mobile)).toBe("Select agent...");
          expect(picked(app, mobile, "")).toBe(1);
          break;
        case `${unit}-mobile-dismiss`:
          await app.waitFor(id("panel-close"), { state: "gone" });
          expect(label(app, mobile)).toBe("Build");
          expect(picked(app, mobile, "")).toBe(0);
          expect(picked(app, mobile, "build")).toBe(0);
          break;
      }
    });
  }

  test("desktop loading and unavailable states show their label without a button", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(id(base))).toMatchObject({ role: "button", name: "Build" });
    expect(app.accessibility(id(`${unit}-none`))).toMatchObject({ role: "button", name: "Not selected" });
    expect(app.accessibility(id(`${unit}-unknown`))).toMatchObject({ role: "button", name: "renamed-agent" });
    for (const status of ["loading", "unavailable"]) {
      for (const suffix of ["", "-selected"]) {
        const frame = `${unit}-${status}${suffix}`;
        expect(app.accessibility(id(frame))?.role).not.toBe("button");
        expect(app.shows(row(frame, ""))).toBe(false);
        expect(picked(app, frame, "")).toBe(0);
      }
    }
  });

  test("mobile readiness disables the button and preserves a selected name", async () => {
    const app = await openUnit(unit);
    await app.press(id(deviceSwitchID));
    for (const [state, name] of [
      ["loading", "Loading..."], ["loading-selected", "Build"],
      ["unavailable", "Unavailable"], ["unavailable-selected", "Build"],
    ]) {
      const frame = `${unit}-mobile-${state}`;
      expect(app.accessibility(id(frame))).toMatchObject({ role: "button", name, disabled: true });
      await expect(app.press(id(frame))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(picked(app, frame, "")).toBe(0);
    }
    expect(app.shows(id("panel-sheet"))).toBe(false);
  });

  test("Ctrl+N and Ctrl+P move the desktop highlight and Enter chooses once", async () => {
    const app = await openUnit(unit);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.keyboard.press("ctrl+n");
    await app.keyboard.press("ctrl+n");
    await app.keyboard.press("ctrl+p");
    await app.keyboard.press("enter");
    await app.waitFor(row(base, ""), { state: "gone" });
    expect(picked(app, base, "build")).toBe(1);
    expect(picked(app, base, "plan")).toBe(0);
  });

  test("a focused mobile trigger opens by keyboard and Escape dismisses its sheet", async () => {
    const app = await openUnit(unit, {}, { state: mobile });
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitFor(id("panel-close"));
    await app.keyboard.press("escape");
    await app.waitFor(id("panel-close"), { state: "gone" });
    expect(picked(app, mobile, "")).toBe(0);
  });

  test("shows the translated no-agent label and preserves the RTL frame", async () => {
    const state = `${unit}-localized`;
    const app = await openUnit(unit, {}, { state });
    await app.waitUntil(() => label(app, state) === "غير محدد");
    expect(app.accessibility(id(state))?.role).toBe("button");
    const frame = app.layout(id(`${state}-frame`));
    const trigger = app.layout(id(state));
    expect(trigger && frame ? trigger.x - frame.x : 0).toBeGreaterThan(0);
  });
});
