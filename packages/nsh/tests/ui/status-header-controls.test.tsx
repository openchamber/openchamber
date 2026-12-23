import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { statusHeaderControlsStates } from "../../src/ui/status-header-controls.states";
import inlineLight from "../../units/status-header-controls/react.light.layout.json";
import inlineDark from "../../units/status-header-controls/react.dark.layout.json";
import belowLight from "../../units/status-header-controls/react.desktop-below-rest.light.layout.json";
import belowDark from "../../units/status-header-controls/react.desktop-below-rest.dark.layout.json";
import touchInlineLight from "../../units/status-header-controls/react.touch-inline-rest.light.layout.json";
import touchInlineDark from "../../units/status-header-controls/react.touch-inline-rest.dark.layout.json";
import touchBelowLight from "../../units/status-header-controls/react.touch-below-rest.light.layout.json";
import touchBelowDark from "../../units/status-header-controls/react.touch-below-rest.dark.layout.json";
import inlineMenu from "../../units/status-header-controls/react.desktop-inline-menu-open.light.layout.json";
import belowMenu from "../../units/status-header-controls/react.desktop-below-menu-open.light.layout.json";
import touchInlineMenu from "../../units/status-header-controls/react.touch-inline-menu-open.light.layout.json";
import touchBelowMenu from "../../units/status-header-controls/react.touch-below-menu-open.light.layout.json";
import inlineTip from "../../units/status-header-controls/react.desktop-inline-hover-refresh.light.layout.json";
import belowTip from "../../units/status-header-controls/react.desktop-below-hover-refresh.light.layout.json";
import touchInlineTip from "../../units/status-header-controls/react.touch-inline-long-press.light.layout.json";
import touchBelowTip from "../../units/status-header-controls/react.touch-below-long-press.light.layout.json";
import { expectReactBox } from "../helpers/react-box";
import type { ReferenceDump } from "../helpers/react-reference";
import { headless, openUnit } from "../helpers/open-unit";

const unit = "status-header-controls";
const references = {
  "desktop-inline": { light: inlineLight, dark: inlineDark, menu: inlineMenu, tip: inlineTip },
  "desktop-below": { light: belowLight, dark: belowDark, menu: belowMenu, tip: belowTip },
  "touch-inline": { light: touchInlineLight, dark: touchInlineDark, menu: touchInlineMenu, tip: touchInlineTip },
  "touch-below": { light: touchBelowLight, dark: touchBelowDark, menu: touchBelowMenu, tip: touchBelowTip },
};

type ReferenceNode = ReferenceDump["nodes"][number];
type State = (typeof statusHeaderControlsStates)[number];

function headlessTextWidth(text: string, size: number) {
  return Math.ceil(Array.from(text).length * size * 0.55);
}

function controlGeometry(state: State, id: string) {
  const control = state.controls.find(control => control.id === id)!;
  const select = control.kind === "select";
  const label = select ? control.options.find(option => option.value === control.value)?.label ?? control.value : control.label;
  const padding = select ? 6 : state.touch ? 12 : 8;
  const chrome = padding * 2 + (select ? 16 : 0);
  const width = Math.min(state.touch ? 128 : 80, chrome + headlessTextWidth(label, 12));
  return { width, labelWidth: width - chrome, padding };
}

function headlessBounds(state: State, node: ReferenceNode) {
  const bounds = { ...node.bounds };
  const id = node.testID.slice(state.id.length + 1);
  if (node.testID === state.id) return bounds;
  if (id === "tooltip") {
    bounds.width = headlessTextWidth(state.controls[0].label, 12.5) + 26;
    return bounds;
  }
  if (id.includes("-option-")) {
    const select = state.controls.find(control => control.kind === "select")!;
    const labelWidth = Math.max(...select.options.map(option => headlessTextWidth(option.label, 13.5)));
    bounds.width = labelWidth + 40;
    const trigger = references[state.id].light.nodes.find(node => node.testID === `${state.id}-${select.id}`)!;
    bounds.x = trigger.bounds.x + controlGeometry(state, select.id).width - bounds.width - 4;
    return bounds;
  }
  const controlId = id.replace(/-(label|arrow)$/, "");
  const { width, labelWidth, padding } = controlGeometry(state, controlId);
  if (id === controlId) bounds.width = width;
  else if (id.endsWith("-label")) bounds.width = labelWidth;
  else {
    const trigger = references[state.id].light.nodes.find(node => node.testID === `${state.id}-${controlId}`)!;
    bounds.x = trigger.bounds.x + width - padding - bounds.width;
  }
  return bounds;
}

function expectBounds(app: App, state: State, node: ReferenceNode) {
  const box = app.layout(`id:${node.testID}`);
  if (!box) throw new Error(`Missing ${node.testID}`);
  const bounds = headless(app) ? headlessBounds(state, node) : node.bounds;
  for (const dimension of ["x", "y", "width", "height"] as const) {
    if (Math.abs(box[dimension] - bounds[dimension]) > 1) {
      throw new Error(`${node.testID}.${dimension}: expected ${bounds[dimension]}, received ${box[dimension]}`);
    }
  }
}

for (const state of statusHeaderControlsStates) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${state.id} bounds, appearance and accessible controls in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme, width: 360, height: 280 }, { case: state.id });
      const ref = references[state.id][scheme];
      expect(app.layout("id:fixture")).toMatchObject({ width: ref.root.width, height: ref.root.height });
      expectReactBox({ id: "fixture", fill: app.viewStyle("id:fixture")?.backgroundColor ?? null }, { id: "fixture", fill: ref.root.background });
      for (const node of ref.nodes) {
        const target = `id:${node.testID}`;
        expectBounds(app, state, node);
        expect(app.viewStyle(target)?.effectiveOpacity).toBe(node.effectiveOpacity);
        expectReactBox({ id: target, fill: app.viewStyle(target)?.backgroundColor ?? null }, { id: target, fill: node.background });
      }
      for (const control of state.controls) {
        const target = `id:${state.id}-${control.id}`;
        const selected = control.kind === "select" && (control.options.find(option => option.value === control.value)?.label ?? control.value);
        expect(app.accessibility(target)?.name).toBe(selected === false ? control.label : `${control.label}: ${selected}`);
        expect(app.accessibility(target)?.role).toBe("button");
        if (control.disabled) {
          expect(app.accessibility(target)?.disabled).toBe(true);
          await expect(app.press(target)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(app.count(`id:${state.id}-${control.id}-option-current`)).toBe(0);
        }
      }
      expect(app.storage()[PROBE_KEY] ?? "").toBe("");
    });
  }

  test(`${state.id} activates, selects and restores on one mount`, async () => {
    const app = await openUnit(unit, { width: 360, height: 280 }, { case: state.id });
    const scope = `id:${state.id}-scope`;
    const current = `${scope}-option-current`;
    const all = `${scope}-option-all`;
    const calls = () => app.storage()[PROBE_KEY];
    await app.press(`id:${state.id}-refresh`);
    expect(calls()).toBe('["refresh"]');
    await app.press(scope);
    for (const node of references[state.id].menu.nodes) {
      if (node.testID.endsWith("-option-current") || node.testID.endsWith("-option-all")) expectBounds(app, state, node);
    }
    expect(app.accessibility(current)?.role).toBe("menuitemradio");
    expect(app.accessibility(current)?.checked).toBe(state.layout === "inline" ? "true" : "false");
    expect(app.accessibility(all)?.checked).toBe("false");
    await app.press(all);
    expect(calls()).toBe('["refresh"]\n["scope","all"]');
    expect(app.accessibility(scope)?.name).toBe("Repository scope: All repositories");
    expect(app.accessibility(all)?.checked).toBe("true");
    expect(app.accessibility(current)?.checked).toBe("false");
    await app.keyboard.press("escape");
    await app.waitFor(all, { state: "gone" });
    await app.press(scope);
    expect(app.accessibility(all)?.checked).toBe("true");
    await app.press(all);
    expect(calls()).toBe('["refresh"]\n["scope","all"]\n["scope","all"]');
    await app.press(current);
    expect(app.accessibility(scope)?.name).toBe("Repository scope: Current repository");
    expect(calls()).toBe('["refresh"]\n["scope","all"]\n["scope","all"]\n["scope","current"]');
  });

  test(`${state.id} reveals the full labels without activating a control`, async () => {
    const app = await openUnit(unit, { platform: state.touch ? "ios" : "linux", width: 360, height: 280, clock: {} }, { case: state.id });
    const tip = `id:${state.id}-tooltip`;
    const tipNode = references[state.id].tip.nodes.find(node => `id:${node.testID}` === tip)!;
    const refresh = `id:${state.id}-refresh`;
    if (state.touch) {
      await app.touch([{ id: 1, actions: [{ type: "down", target: refresh }, { type: "pause", duration: 650 }] }]);
      expect(app.shows(tip)).toBe(true);
      expectBounds(app, state, tipNode);
      await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
      await app.wait(1800);
      expect(app.shows(tip)).toBe(false);
    } else {
      await app.hover(refresh);
      await app.waitFor(tip);
      expectBounds(app, state, tipNode);
      await app.hover(`id:${state.id}-scope`);
      await app.waitUntil(() => app.texts().includes("Repository scope"));
      await app.hover("id:fixture");
      await app.waitFor(tip, { state: "gone" });
      await app.keyboard.press("tab");
      await app.waitFor(tip);
      expect(app.storage()[PROBE_KEY] ?? "").toBe("");
      await app.keyboard.press("enter");
      expect(app.storage()[PROBE_KEY]).toBe('["refresh"]');
      await app.keyboard.press("tab");
      await app.keyboard.press("enter");
      await app.keyboard.press("down");
      await app.keyboard.press("enter");
      expect(app.storage()[PROBE_KEY]).toBe('["refresh"]\n["scope","all"]');
      return;
    }
    expect(app.storage()[PROBE_KEY] ?? "").toBe("");
  });
}
