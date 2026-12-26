import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import type { ReviewFlowExecution } from "../../src/ui/review-flow-dialog";
import { reviewFlowDialogStates, reviewFlowFixtureState } from "../../src/ui/review-flow-dialog.states";
import reactDark from "../../units/review-flow-dialog/react.dark.layout.json";
import reactLight from "../../units/review-flow-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHoverFill } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const UNIT = "review-flow-dialog";
const BASE = `${UNIT}-base`;
const part = (name: string, state = "base") => `id:${UNIT}-${state}-${name}`;
const openFlow = (state: keyof typeof reviewFlowDialogStates = "base") =>
  openUnit(UNIT, { width: reviewFlowFixtureState(state).width ?? 1280 }, { state });

const initial = {
  providerID: "opencode-go", modelID: "flash", variant: "high", agent: "build",
  generateHandoff: true, autoReview: false,
} satisfies ReviewFlowExecution;

function confirmations(app: App): unknown[] {
  return (app.storage()[PROBE_KEY] ?? "").split("\n")
    .filter((line) => line.startsWith("onConfirm:"))
    .map((line) => JSON.parse(line.slice("onConfirm:".length)));
}

describe("ReviewFlowDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`compares the open dialog and its controls with React in ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      const texts = app.texts();
      const nodes: (ReferenceNode & { text?: string })[] = react.nodes;
      const ids = [BASE, ...[
        "title", "description", "info", "handoff", "auto-review", "handoff-box", "auto-review-box",
        "model-label", "thinking-label", "agent-label", "model", "thinking", "agent", "cancel", "start", "close",
      ].map((name) => `${BASE}-${name}`)];
      for (const id of ids) {
        const expected = nodes.find((node) => node.testID === id);
        expect(expected?.bounds.height ?? 0).toBeGreaterThan(0);
        const view = `id:${id}${id === `${BASE}-model-label` ? " >> nth=0" : id === `${BASE}-model` ? "-trigger" : ""}`;
        expect(app.shows(view)).toBe(true);
        expectReactBox({ id: id, height: app.layout(view)?.height }, { id: id, height: expected?.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(view)?.backgroundColor ?? null }, { id, fill: expected?.background });
        // React's fixture never finishes loading its models, so it knows no thinking level and no agent either. Close is an icon with a name.
        if (expected?.text && ![`${BASE}-model`, `${BASE}-thinking`, `${BASE}-agent`, `${BASE}-close`].includes(id)) expect(texts).toContain(expected.text);
      }
      await expectHoverFill(app, react, `${BASE}-start`);
    });
  }

  test("exposes the dialog, names and roles without extra label tab stops", async () => {
    const app = await openFlow();
    expect(app.accessibility("role:dialog")).toMatchObject({
      name: "Review changes", description: "Start a separate review session for the current changes.",
    });
    expect(app.accessibility(part("handoff-box"))).toMatchObject({
      role: "checkbox", name: "Generate handoff", checked: "true", disabled: false,
    });
    expect(app.accessibility(part("auto-review-box"))).toMatchObject({
      role: "checkbox", name: "Run automatic review loop", checked: "false", disabled: false,
    });
    for (const [control, name] of [
      ["model-trigger", "Flash Review"], ["agent", "Build"], ["cancel", "Cancel"], ["start", "Review"], ["close", "Close"],
    ]) {
      expect(app.accessibility(part(control))).toMatchObject({ role: "button", name, disabled: false });
    }
    const thinking = app.accessibility(part("thinking"));
    expect(thinking).toMatchObject({ role: "button", disabled: false });
    expect(thinking?.name.toLowerCase()).toBe("high");

    await app.keyboard.press("enter");
    expect(confirmations(app)).toEqual([]);
    const restingFill = app.viewStyle(part("handoff-box"))?.backgroundColor ?? null;
    await app.keyboard.press("tab");
    expect(app.viewStyle(part("handoff-box"))?.backgroundColor ?? null).not.toBe(restingFill);
    await app.keyboard.press("enter");
    expect(app.accessibility(part("handoff-box"))?.checked).toBe("true");
    await app.keyboard.press("space");
    expect(app.accessibility(part("handoff-box"))?.checked).toBe("false");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(app.accessibility(part("auto-review-box"))?.checked).toBe("true");
    await app.keyboard.press("ctrl+enter");
    expect(confirmations(app)).toEqual([{ ...initial, generateHandoff: false, autoReview: true }]);
  });

  test("loads the requested directory on open and resets options on reopen", async () => {
    const app = await openFlow("closed");
    const state = "closed";
    expect(app.count(`id:${UNIT}-${state}`)).toBe(0);
    expect(probeCount(app, "loadAgentsStoreAgents")).toBe(0);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitFor(`id:${UNIT}-${state}`);
    const directory = "/workspace/openchamber";
    expect(probeCount(app, `loadProviders:${JSON.stringify({ directory, source: "reviewFlowDialog" })}`)).toBe(1);
    expect(probeCount(app, `loadAgents:${JSON.stringify({ directory })}`)).toBe(1);
    expect(probeCount(app, "loadAgentsStoreAgents")).toBe(1);
    await app.press(part("handoff", state));
    await app.press(part("auto-review", state));
    await app.press(part("cancel", state));
    await app.waitUntil(() => !app.shows(`id:${UNIT}-${state}`));
    expect(probeCount(app, "onOpenChange:false")).toBe(1);
    await app.keyboard.press("cmd+enter");
    expect(confirmations(app)).toEqual([]);
    await app.keyboard.press("enter");
    await app.waitFor(part("start", state));
    await app.press(part("start", state));
    expect(probeCount(app, "loadAgentsStoreAgents")).toBe(2);
    expect(confirmations(app)).toEqual([initial]);
  });

  for (const key of ["cmd+enter", "ctrl+enter", "ctrl+shift+enter"]) {
    test(`${key} submits the full execution once`, async () => {
      const app = await openFlow();
      await app.keyboard.press(key);
      await app.keyboard.press(key);
      expect(confirmations(app)).toEqual([initial]);
      expect(app.accessibility(part("start"))).toMatchObject({ role: "button", name: "Starting...", disabled: true });
    });
  }

  test("selects thinking and a primary agent, then clears thinking on model change", async () => {
    const app = await openFlow();
    await app.press(part("thinking"));
    const low = app.accessibility("role:menu")?.children.find((node) => node.name.toLowerCase() === "low");
    expect(low?.role).toBe("menuitem");
    if (low) await app.press(`role:menuitem[${low.name}]`);
    expect(app.accessibility(part("thinking"))?.name.toLowerCase()).toBe("low");
    await app.press(part("agent"));
    expect(app.count("role:menuitem[Worker]")).toBe(0);
    await app.press("role:menuitem[Plan]");
    expect(app.accessibility(part("agent"))?.name).toBe("Plan");
    await app.press(part("model-trigger"));
    await app.waitFor(part("model-picker-search"));
    await app.type(part("model-picker-search"), "Quick");
    await app.keyboard.press("enter");
    expect(app.accessibility(part("model-trigger"))?.name).toBe("Quick Review");
    expect(app.accessibility(part("thinking"))?.role).not.toBe("button");
    expect(app.texts()).toContain("Default");
    await app.press(part("start"));
    expect(confirmations(app)).toEqual([{ ...initial, modelID: "quick", variant: "", agent: "plan" }]);
  });

  for (const [picker, tabCount, expected] of [
    ["thinking", 4, { ...initial, variant: "" }],
    ["agent", 5, { ...initial, agent: "" }],
  ] as const) {
    test(`${picker} opens from its Tab stop and Enter chooses the first option`, async () => {
      const app = await openFlow();
      for (let tab = 0; tab < tabCount; tab += 1) await app.keyboard.press("tab");
      await app.keyboard.press("enter");
      expect(app.accessibility(part(picker))?.expanded).toBe(true);
      await app.keyboard.press("enter");
      expect(app.accessibility(part(picker))?.expanded).toBe(false);
      await app.press(part("start"));
      expect(confirmations(app)).toEqual([expected]);
    });
  }

  for (const [state, change] of [
    ["no-variants", { modelID: "quick", variant: "" }],
    ["fallback", { variant: "" }],
    ["space-allowed", {}],
    ["space-fallback", { providerID: "anthropic", modelID: "space-review", variant: "" }],
    ["remote-catalog", { variant: "remote" }],
    ["no-auto-review", {}],
  ] as const) {
    test(`starts with the selection React resolves in ${state}`, async () => {
      const app = await openFlow(state);
      expect(app.count(part("auto-review-box", state))).toBe(state === "no-auto-review" ? 0 : 1);
      if (state === "remote-catalog") expect(app.accessibility(part("model-trigger", state))?.name).toBe("Remote Flash Review");
      await app.press(part("start", state));
      expect(confirmations(app)).toEqual([{ ...initial, ...change }]);
    });
  }

  for (const [state, label] of [
    ["empty", "Not selected"], ["loading", "Loading..."], ["unavailable", "Unavailable"],
    ["empty-provider", "Not selected"], ["space-empty", "Not selected"],
  ] as const) {
    test(`cannot start without a model in ${state}`, async () => {
      const app = await openFlow(state);
      const model = app.accessibility(part("model-trigger", state));
      expect(model?.name).toBe(label);
      expect(model?.disabled).toBe(state === "loading" || state === "unavailable");
      if (state === "loading" || state === "unavailable") {
        expect(app.accessibility(part("agent", state))?.role).not.toBe("button");
        expect(app.texts()).toContain(label);
      }
      expect(app.texts()).toContain("Default");
      expect(app.accessibility(part("start", state))).toMatchObject({ role: "button", name: "Review", disabled: true });
      await expect(app.press(part("start", state))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      await app.keyboard.press("ctrl+enter");
      await app.keyboard.press("cmd+enter");
      expect(confirmations(app)).toEqual([]);
    });
  }

  for (const exit of ["cancel", "close", "escape", "backdrop"]) {
    test(`${exit} dismisses once without confirming`, async () => {
      const app = await openFlow();
      if (exit === "escape") await app.keyboard.press("escape");
      else if (exit === "backdrop") await app.press(part(exit), { position: { x: 8, y: 8 } });
      else await app.press(part(exit));
      await app.waitUntil(() => !app.shows(`id:${BASE}`));
      expect(probeCount(app, "onOpenChange:false")).toBe(1);
      expect(confirmations(app)).toEqual([]);
    });
  }

  test("submitting blocks changes to checkboxes, dismissal and repeat confirmation", async () => {
    const state = "submitting";
    const app = await openFlow(state);
    for (const name of ["handoff-box", "auto-review-box", "cancel", "start"]) {
      expect(app.accessibility(part(name, state))?.disabled).toBe(true);
      await expect(app.press(part(name, state))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(app.accessibility(part("thinking", state))?.role).not.toBe("button");
    for (const name of ["model-trigger", "agent", "close"]) {
      expect(app.accessibility(part(name, state))).toMatchObject({ role: "button", disabled: false });
    }
    await app.press(part("handoff", state));
    await app.press(part("auto-review", state));
    expect(app.accessibility(part("handoff-box", state))?.checked).toBe("true");
    expect(app.accessibility(part("auto-review-box", state))?.checked).toBe("false");
    await app.press(part("close", state));
    await app.press(part("backdrop", state), { position: { x: 8, y: 8 } });
    await app.keyboard.press("escape");
    await app.keyboard.press("ctrl+enter");
    expect(app.shows(`id:${UNIT}-${state}`)).toBe(true);
    expect(probeCount(app, "onOpenChange:false")).toBe(0);
    expect(confirmations(app)).toEqual([]);
  });

  test("the narrow dialog fits and the Arabic footer mirrors", async () => {
    const narrow = await openFlow("narrow");
    expect(narrow.layout(`id:${UNIT}-narrow`)?.width).toBe(358);
    expect(narrow.accessibility(part("model-trigger", "narrow"))?.name).toContain("A very long review model name");
    const rtl = await openFlow("rtl");
    await rtl.waitFor(part("start", "rtl"));
    expect(rtl.accessibility(part("start", "rtl"))?.name).toBe("مراجعة");
    expect(rtl.layout(part("start", "rtl"))?.x ?? Infinity).toBeLessThan(rtl.layout(part("cancel", "rtl"))?.x ?? -Infinity);
  });
});
