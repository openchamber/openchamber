import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { permissionAutoAcceptButtonStates, permissionButtonIds as ids } from "../../src/ui/permission-auto-accept-button.states";
import interactions from "../../units/permission-auto-accept-button/interactions.json";
import reactDark from "../../units/permission-auto-accept-button/react.dark.layout.json";
import reactLight from "../../units/permission-auto-accept-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const unit = "permission-auto-accept-button";
const selector = (id: string) => `id:${id}`;
const tooltip = (id: string) => selector(`${id}-tooltip`);
const ask = "Permissions : demander à chaque fois";
const safety = "Permissions : filet de sécurité, demander seulement avant les actions risquées";
const auto = "Permissions : tout accepter";
const missing = "Permissions : demander à chaque fois. « Filet de sécurité » et « tout accepter » nécessitent le plugin OpenChamber : Paramètres → Général → Serveur OpenCode.";
const remote = "Permissions : demander à chaque fois. « Filet de sécurité » et « tout accepter » nécessitent OpenCode sur cet ordinateur.";

const labels = new Map([
  [ids.pluginMissing, missing],
  [ids.ask, ask],
  [ids.safety, safety],
  [ids.auto, auto],
  [ids.inactive, ask],
  [ids.remote, remote],
  [ids.narrow, ask],
  [ids.vscode, ask],
  [ids.rtl, safety],
]);

type InteractionOutcome = { open?: string; press?: string; label?: string };

const cases = new Map<string, InteractionOutcome>([
  [`${unit}-hover`, { open: ids.safety }],
  [`${unit}-hover-dismissed`, {}],
  [`${unit}-pointer-cycle`, { press: ids.safety, label: auto }],
  [`${unit}-tab`, { open: ids.ask }],
  [`${unit}-next-tab`, { open: ids.safety }],
  [`${unit}-enter`, { press: ids.ask, label: safety }],
  [`${unit}-space`, { press: ids.ask, label: safety }],
  [`${unit}-inactive-press`, { press: ids.inactive, label: ask }],
  [`${unit}-lock-press`, { press: ids.pluginMissing, label: missing }],
  [`${unit}-rtl-hover`, { open: ids.rtl }],
]);

async function openFixture() {
  const app = await openUnit(unit, { platform: "linux", clock: {} });
  await app.waitFor(tooltip(ids.pluginMissing));
  return app;
}

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if (step.press) await app.press(selector(step.press));
    if (step.hover) await app.hover(selector(step.hover));
    if (step.key) await app.keyboard.press(step.key.toLowerCase());
    if (step.waitFor) await app.waitFor(selector(step.waitFor));
  }
}

describe("PermissionAutoAcceptButton", () => {
  for (const [scheme, dump] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every button, icon, frame and open tooltip has React's height and fill in ${scheme}`, async () => {
      const app = await openUnit(unit, { platform: "linux", colorScheme: scheme, clock: {} });
      await app.waitFor(tooltip(ids.pluginMissing));
      const reference: { nodes: (ReferenceDump["nodes"][number] & { text?: string | null })[] } = dump;
      const expectedIds = permissionAutoAcceptButtonStates.flatMap(({ id }) => [id, `${id}-frame`, `${id}-icon`]);
      expectedIds.push(`${ids.pluginMissing}-tooltip`);
      for (const id of expectedIds) {
        expect(reference.nodes.filter((node) => node.testID === id)).toHaveLength(1);
        expect(app.count(selector(id))).toBe(1);
      }
      expectReferenceBoxes(app, reference);
      const popup = reference.nodes.find((node) => node.testID === `${ids.pluginMissing}-tooltip`);
      expect(popup?.text).toBe(missing);
      for (const node of reference.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });
  }

  test("all modes and lock reasons name a button; dimmed buttons still accept the composer's action", async () => {
    const app = await openFixture();
    for (const { id } of permissionAutoAcceptButtonStates) {
      const button = app.accessibility(selector(id));
      expect(button?.role).toBe("button");
      expect(button?.name).toBe(labels.get(id));
      expect(button?.disabled ?? false).toBe(false);
    }
    await app.press(selector(ids.remote));
    expect(probeCount(app, `${ids.remote}:cycle`)).toBe(1);
    expect(app.accessibility(selector(ids.remote))?.name).toBe(remote);
  });

  for (const { id, steps } of interactions) {
    test(id, async () => {
      const app = await openFixture();
      const outcome = cases.get(id);
      if (!outcome) throw new Error(`Missing expected outcome for ${id}`);
      await play(app, steps);
      for (const state of permissionAutoAcceptButtonStates) {
        expect(probeCount(app, `${state.id}:cycle`)).toBe(state.id === outcome.press ? 1 : 0);
      }
      if (outcome.press) expect(app.accessibility(selector(outcome.press))?.name).toBe(outcome.label);
      if (outcome.open) {
        expect(app.shows(tooltip(outcome.open))).toBe(true);
        expect(app.texts()).toContain(labels.get(outcome.open));
        const anchor = app.layout(selector(outcome.open));
        const bubble = app.layout(tooltip(outcome.open));
        expect(anchor!.y - (bubble!.y + bubble!.height)).toBe(8);
      }
      for (const state of permissionAutoAcceptButtonStates) {
        if (state.props.withTooltip && state.id !== outcome.open) {
          await app.waitFor(tooltip(state.id), { state: "gone" });
        }
      }
    });
  }

  test("hover waits for the tooltip delay and the unassigned shortcut adds no hint text", async () => {
    const app = await openFixture();
    await app.keyboard.press("escape");
    await app.hover(selector(ids.safety));
    await app.clock?.runFor(200);
    expect(app.shows(tooltip(ids.safety))).toBe(false);
    await app.waitFor(tooltip(ids.safety));
    expect(app.texts()).toContain(safety);
    expect(app.texts()).not.toContain("Ctrl + K, A");
    await app.hover(selector(`${ids.narrow}-frame`));
    await app.waitFor(tooltip(ids.safety), { state: "gone" });
  });

  test("the default and rebound shortcut are shown alongside the unchanged localized label", async () => {
    const app = await openFixture();
    await app.keyboard.press("escape");
    await app.press(selector(ids.narrow));
    expect(probeCount(app, `${ids.narrow}:cycle`)).toBe(1);
    await app.hover(selector(ids.auto));
    await app.waitFor(tooltip(ids.auto));
    expect(app.texts()).toContain(auto);
    expect(app.texts()).toContain("Ctrl + K, A");
    await app.press(selector(ids.vscode));
    expect(probeCount(app, `${ids.vscode}:cycle`)).toBe(1);
    await app.hover(selector(ids.rtl));
    await app.waitFor(tooltip(ids.rtl));
    expect(app.texts()).toContain(safety);
    expect(app.texts()).toContain("Alt + J");
    expect(app.texts()).not.toContain("Ctrl + K, A");
  });

  test("the narrow touch target cycles with a tap and does not show a tooltip", async () => {
    const app = await openUnit(unit, { platform: "ios" }, { closed: "true" });
    await app.waitFor(selector(ids.narrow));
    await app.press(selector(ids.narrow));
    expect(probeCount(app, `${ids.narrow}:cycle`)).toBe(1);
    expect(app.accessibility(selector(ids.narrow))?.name).toBe(safety);
    expect(app.shows(tooltip(ids.narrow))).toBe(false);
  });
});
