import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  machineMoveFixtureID as unit, machineMoveFixtureMarks, moveMachineIDs,
  sessionMachineMoveItemsStates,
} from "../../src/ui/session-machine-move-items.states";
import interactions from "../../units/session-machine-move-items/interactions.json";
import reactDark from "../../units/session-machine-move-items/react.dark.layout.json";
import reactLight from "../../units/session-machine-move-items/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string;
  text: string | null;
  bounds: { height: number };
  background: string | null;
  states: { hover: { background: string | null }; active: { background: string | null } };
};

const refs = { light: reactLight, dark: reactDark };
const referenceNodes = (scheme: keyof typeof refs): ReferenceNode[] => refs[scheme].nodes;
const id = (part: string) => `${unit}-${part}`;
const selector = (part: string) => `id:${id(part)}`;
const fill = (app: App, part: string) => app.viewStyle(selector(part))?.backgroundColor ?? null;
const first = `local-${moveMachineIDs.unnamed}`;
const workshop = `local-${moveMachineIDs.workshop}`;
const offline = `local-${moveMachineIDs.offline}`;
const [local, remote, narrow, rtl] = sessionMachineMoveItemsStates;
const longName = machineMoveFixtureMarks[1].name;
const missing = "project not there yet";

const keys = new Map([
  ["ArrowDown", "down"], ["Enter", "enter"], ["Escape", "escape"],
  ["Control+n", "ctrl+n"], ["Control+p", "ctrl+p"],
]);

async function play(app: App, name: string) {
  const interaction = interactions.find((entry) => entry.id === name);
  if (!interaction) throw new Error(`Unknown interaction: ${name}`);
  await app.waitFor(`id:${interaction.from}-heading`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("hover" in step) await app.hover(`id:${step.hover}`);
    if ("key" in step && step.key) {
      const key = keys.get(step.key);
      if (!key) throw new Error(`Unknown key: ${step.key}`);
      await app.keyboard.press(key);
      if (key === "escape") await app.waitUntil(() => app.count(selector("local-heading")) === 0);
    }
    if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

function requestFor(state: typeof local, machineId: string) {
  return { kind: "move-session", sessionId: state.props.sessionId, title: state.props.title, source: state.props.source, machineId };
}

const checkoutRequest = {
  kind: "use-project",
  directory: local.props.directory,
  label: local.props.projectLabel,
  machineId: moveMachineIDs.workshop,
  next: { kind: "move", sessionId: local.props.sessionId, title: local.props.title },
};

describe("SessionMachineMoveItems", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every group and row draws with React's height, fill and text (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const nodes = referenceNodes(scheme);
      for (const state of sessionMachineMoveItemsStates) {
        const required = [
          state.id, `${state.id}-frame`, `${state.id}-heading`,
          ...(state.props.source ? [`${state.id}-local`] : []),
          ...machineMoveFixtureMarks.filter((mark) => mark.id !== state.props.source).map((mark) => `${state.id}-${mark.id}`),
        ];
        for (const testID of required) expect(nodes.filter((node) => node.testID === testID)).toHaveLength(1);
      }
      for (const node of nodes.filter((entry) => sessionMachineMoveItemsStates.some((state) => entry.testID === state.id || entry.testID.startsWith(`${state.id}-`)))) {
        const target = `id:${node.testID}`;
        expect(app.count(target)).toBe(1);
        expectReactBox({ id: node.testID, height: app.layout(target)?.height, fill: app.viewStyle(target)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
        if (node.text) expect(app.texts()).toContain(node.text);
      }
    });

    test(`hover highlights an available row and leaves a disabled one unlit (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await play(app, "hover-an-offline-machine");
      expect(fill(app, offline)).toBe(null);
      await play(app, "hover-an-available-machine");
      const expected = referenceNodes(scheme).find((node) => node.testID === id(workshop));
      expectReactBox({ id: workshop, hover: fill(app, workshop) }, { id: workshop, hover: expected?.states.hover.background });
      expect(expected?.states.active.background).toBe(expected?.states.hover.background);
    });
  }

  test("names each group and option and never offers the source machine as a destination", async () => {
    const app = await openUnit(unit);
    for (const state of [local, remote, narrow, rtl]) {
      expect(app.accessibility(`id:${state.id}`)).toMatchObject({ role: "group", name: "Other machines" });
      if (state.props.source) {
        expect(app.count(`id:${state.id}-${state.props.source}`)).toBe(0);
        expect(app.accessibility(`id:${state.id}-local`)).toMatchObject({ role: "menuitem", name: "This computer", disabled: false });
      } else {
        expect(app.count(`id:${state.id}-local`)).toBe(0);
        expect(app.accessibility(`id:${state.id}-${moveMachineIDs.unnamed}`)).toMatchObject({ role: "menuitem", name: "Unnamed machine", disabled: false });
      }
      expect(app.accessibility(`id:${state.id}-${moveMachineIDs.workshop}`)).toMatchObject({
        role: "menuitem", name: state.props.source ? longName : `${longName} ${missing}`, disabled: false,
      });
      expect(app.accessibility(`id:${state.id}-${moveMachineIDs.offline}`)).toMatchObject({
        role: "menuitem", name: state.props.source ? "Studio offline" : `Studio ${missing} · offline`, disabled: true,
      });
    }
    await expect(app.press(selector(offline))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "move-session")).toBe(0);
    expect(probeCount(app, "use-project")).toBe(0);
    expect(app.shows(selector("local-heading"))).toBe(true);
  });

  for (const [name, request] of [
    ["move-to-this-computer", requestFor(remote, "local")],
    ["move-between-machines", requestFor(remote, moveMachineIDs.workshop)],
    ["move-to-existing-checkout", requestFor(local, moveMachineIDs.unnamed)],
    ["checkout-before-moving", checkoutRequest],
    ["keyboard-checkout-before-moving", checkoutRequest],
  ] as const) {
    test(`${name} sends the entire request exactly once and closes the menu`, async () => {
      const app = await openUnit(unit);
      await play(app, name);
      expect(probeCount(app, request.kind)).toBe(1);
      expect(probeCount(app, JSON.stringify(request))).toBe(1);
      expect(probeCount(app, request.kind === "move-session" ? "use-project" : "move-session")).toBe(0);
      await app.waitUntil(() => !app.shows(selector("local-heading")));
    });
  }

  test("arrows and Ctrl+N/P move the highlight without choosing, and Escape returns to the trigger", async () => {
    const app = await openUnit(unit);
    await play(app, "keyboard-highlight");
    const highlight = referenceNodes("light").find((node) => node.testID === id(workshop))?.states.hover.background;
    expectReactBox({ id: workshop, hover: fill(app, workshop) }, { id: workshop, hover: highlight });
    expect(fill(app, first)).toBe(null);
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows(selector("local-heading")));
    await app.keyboard.press("enter");
    await app.waitFor(selector(first));
    expectReactBox({ id: first, hover: fill(app, first) }, { id: first, hover: highlight });
    expect(probeCount(app, "move-session")).toBe(0);
    expect(probeCount(app, "use-project")).toBe(0);
  });

  test("Escape dismisses the menu without choosing a machine", async () => {
    const app = await openUnit(unit);
    await play(app, "keyboard-dismiss");
    expect(app.accessibility(selector("trigger"))?.expanded ?? false).toBe(false);
    expect(probeCount(app, "move-session")).toBe(0);
    expect(probeCount(app, "use-project")).toBe(0);
  });

  test("without paired machines the local section is empty and a remote session can still move home", async () => {
    const app = await openUnit(unit);
    await play(app, "empty-and-remote-only");
    expect(app.accessibility(selector("empty"))?.children.filter((child) => child.role === "menuitem")).toHaveLength(0);
    expect(app.accessibility(selector("remote-only-local"))).toMatchObject({ role: "menuitem", name: "This computer", disabled: false });
    expect(app.layout(selector("empty"))?.height).toBe(26);
    expect(app.layout(selector("remote-only"))?.height).toBe(54);
  });

  test("the RTL section uses the real Arabic catalog after a locale change", async () => {
    const app = await openUnit(unit);
    await play(app, "translated-rtl");
    expect(app.accessibility(selector("rtl"))).toMatchObject({ role: "group", name: "أجهزة أخرى" });
    expect(app.accessibility(selector(`rtl-${moveMachineIDs.offline}`))?.name).toBe("Studio المشروع غير موجود هناك بعد · غير متصل");
    expect(app.texts()).toContain("هذا الكمبيوتر");
  });
});
