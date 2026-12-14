import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { SAVED_WORKFLOWS_DIRECTORY, SAVED_WORKFLOWS_ERROR, savedWorkflowsViewStates } from "../../src/ui/saved-workflows-view.states";
import interactions from "../../units/saved-workflows-view/interactions.json";
import reactDark from "../../units/saved-workflows-view/react.dark.layout.json";
import reactLight from "../../units/saved-workflows-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "saved-workflows-view";
const selector = (part: string) => `id:${unit}-${part}`;
const offDialog = selector("off-confirm-popup");
const noTriggers = "It runs only when you start it. Ask an agent to add a schedule or a webhook.";

const setProbe = (part: string, name: string, enabled: boolean, fingerprint: string) =>
  `${unit}-${part}:set:${JSON.stringify({ directory: SAVED_WORKFLOWS_DIRECTORY, name, enabled, fingerprint })}`;
const loadProbe = (part: string) => `${unit}-${part}:load:${SAVED_WORKFLOWS_DIRECTORY}`;
const enable = setProbe("off", "pr-review", true, "f2");
const disable = setProbe("base", "nightly-audit", false, "f1");

async function play(app: App, outcome: string) {
  const interaction = interactions.find(({ id }) => id === `${unit}-${outcome}`);
  if (!interaction) throw new Error(`Missing interaction: ${outcome}`);
  const steps: readonly { press?: string; hover?: string; waitFor?: string; key?: string }[] = interaction.steps;
  for (const step of steps) {
    if (step.press) await app.press(`id:${step.press}`);
    else if (step.hover) await app.hover(`id:${step.hover}`);
    else if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if (step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
  }
}

describe("SavedWorkflowTriggers", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`all states have the React height and fill (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const ids = savedWorkflowsViewStates.flatMap(({ id, workflow }) => {
        const triggers = workflow.triggers ?? [];
        const webhook = !workflow.error && triggers.some((trigger) => "webhook" in trigger);
        return [
          `${id}-frame`, id,
          ...(triggers.length ? [`${id}-state`, `${id}-switch`, `${id}-switch-thumb`] : []),
          ...triggers.flatMap((trigger, index) => {
            const line = `${id}-trigger-${index}`;
            return "webhook" in trigger ? [line] : [
              line, `${line}-label`,
              ...(trigger.nextFireAt ? [`${line}-separator`, `${line}-next`] : []),
              ...(trigger.error ? [`${line}-error`] : []),
            ];
          }),
          ...(workflow.approval === "outdated" ? [`${id}-outdated`] : []),
          ...(workflow.lastFire ? [`${id}-last-fire`] : []),
          ...(webhook ? [`${id}-webhook-warning`, `${id}-webhook-section`] : []),
        ];
      });
      for (const id of ids) {
        expect({ id, reference: react.nodes.some((node: ReferenceNode) => node.testID === id) }).toEqual({ id, reference: true });
        expect(app.count(`id:${id}`)).toBe(1);
      }
      expectHeightsAndFills(app, react, ids);
    });
  }

  test("shows the text React renders for schedules, events and run outcomes", async () => {
    const app = await openUnit(unit);
    const expectedTexts = reactLight.nodes.flatMap((node: { text?: string }) => node.text ? [node.text] : []);
    expect(expectedTexts).toContain("Schedule 0 9 * * 1-5, Europe/Kyiv");
    for (const text of expectedTexts) expect(app.texts()).toContain(text);
    expect(app.count(`${selector("off-trigger-0")} >> text:Event pr`)).toBe(1);
    expect(app.count(`${selector("off-trigger-1")} >> text:Event issue`)).toBe(1);
    expect(app.count(`${selector("outdated-trigger-0")} >> text:Schedule 0 8 * * 1`)).toBe(1);
    expect(app.texts()).toContain("The schedule could not be read after the last edit of the file");
    expect(app.texts().find((text) => text.startsWith("Started "))).toBeDefined();
    expect(app.texts().find((text) => text.startsWith("Did not start ") && text.endsWith(": the agent stopped"))).toBeDefined();
    expect(app.texts().find((text) => text.startsWith("Did not start ") && text.trimEnd().endsWith(":"))).toBeDefined();
    expect(app.texts().find((text) => text.startsWith("Skipped ") && text.endsWith(": two runs were already open"))).toBeDefined();
    expect(app.texts().find((text) => text.startsWith("Waiting ") && text.endsWith(": waiting for a free slot"))).toBeDefined();
  });

  test("a manual workflow has no switch; broken workflows keep their trigger lines but cannot be switched", async () => {
    const app = await openUnit(unit);
    expect(app.texts()).toContain(noTriggers);
    expect(app.count(selector("none-switch"))).toBe(0);
    for (const part of ["broken", "webhook-broken"]) {
      const control = selector(`${part}-switch`);
      expect(app.accessibility(control)).toMatchObject({ role: "switch", disabled: true, checked: "false", busy: false });
      await expect(app.press(control)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(app.count(selector(`${part}-trigger-0`))).toBe(1);
    }
    expect(app.texts()).toContain("Webhook from any service");
    expect(app.texts()).toContain("Turn it on to get its webhook address.");
    expect(app.texts()).toContain("Webhook from GitHub: push");
    expect(app.count(selector("webhook-broken-webhook-warning"))).toBe(0);
    expect(app.count(selector("webhook-broken-webhook-section"))).toBe(0);
    expect(probeCount(app, setProbe("broken", "broken", true, "f1"))).toBe(0);
  });

  test("the switches use workflow names and reflect the current approval", async () => {
    const app = await openUnit(unit);
    for (const part of ["base", "off", "outdated"]) {
      const checked = part === "base";
      const name = part === "base" ? "nightly-audit" : part === "off" ? "pr-review" : "weekly-report";
      expect(app.accessibility(selector(`${part}-switch`))).toMatchObject({
        role: "switch", name: `Let ${name} start on its own`, disabled: false, busy: false, checked: String(checked),
      });
      expect(app.count(`${selector(`${part}-state`)} >> text:${checked ? "On" : "Off"}`)).toBe(1);
    }
    expect(app.count(selector("outdated-outdated"))).toBe(1);
  });

  test("the approval dialog has a workflow-specific title and enabled Cancel, Allow and Close controls", async () => {
    const app = await openUnit(unit);
    await play(app, "confirm-open");
    expect(app.accessibility("role:dialog[Let pr-review start on its own?]")?.name).toBe("Let pr-review start on its own?");
    expect(app.texts()).toContain("It runs without asking each time its schedule or event fires; its results and questions wait in this panel. Editing the file turns it off until you allow it again.");
    expect(app.accessibility(selector("off-confirm-decline"))).toMatchObject({ role: "button", name: "Cancel", disabled: false });
    expect(app.accessibility(selector("off-confirm-action"))).toMatchObject({ role: "button", name: "Allow", disabled: false });
    expect(app.accessibility("role:button[Close]")).toMatchObject({ role: "button", name: "Close", disabled: false });
    expect(probeCount(app, enable)).toBe(0);
  });

  for (const outcome of ["confirm-declined", "confirm-escaped", "keyboard-decline", "keyboard-close"]) {
    test(`${outcome} closes confirmation without writing or reloading`, async () => {
      const app = await openUnit(unit);
      await play(app, outcome);
      await app.waitFor(offDialog, { state: "gone" });
      expect(app.accessibility(selector("off-switch"))?.checked).toBe("false");
      expect(probeCount(app, enable)).toBe(0);
      expect(probeCount(app, loadProbe("off"))).toBe(0);
      if (outcome === "keyboard-decline") {
        await app.keyboard.press("space");
        await app.waitFor(offDialog);
      }
    });
  }

  for (const outcome of ["confirmed", "keyboard-confirmed"]) {
    test(`${outcome} writes the approved fingerprint once and reloads the right directory`, async () => {
      const app = await openUnit(unit);
      await play(app, outcome);
      await app.waitUntil(() => app.accessibility(selector("off-switch"))?.checked === "true");
      await app.waitFor(offDialog, { state: "gone" });
      expect(probeCount(app, enable)).toBe(1);
      expect(probeCount(app, loadProbe("off"))).toBe(1);
      expect(app.count(`${selector("off-state")} >> text:On`)).toBe(1);
    });
  }

  test("Tab reaches the switch, and turning triggers off needs no confirmation", async () => {
    const app = await openUnit(unit);
    await play(app, "focus-switch");
    expect(app.texts()).toContain("Start on its own when a trigger fires");
    expect(probeCount(app, disable)).toBe(0);
    await app.keyboard.press("space");
    await app.waitUntil(() => app.accessibility(selector("base-switch"))?.checked === "false");
    expect(probeCount(app, disable)).toBe(1);
    expect(probeCount(app, loadProbe("base"))).toBe(1);
    expect(app.count(selector("base-confirm-popup"))).toBe(0);
  });

  test("clicking a switch can turn it off, and Tab skips disabled and absent switches", async () => {
    const app = await openUnit(unit);
    await play(app, "turned-off");
    await app.waitUntil(() => app.accessibility(selector("base-switch"))?.checked === "false");
    expect(probeCount(app, disable)).toBe(1);
    expect(probeCount(app, loadProbe("base"))).toBe(1);
    expect(app.count(selector("base-confirm-popup"))).toBe(0);
    const keyboard = await openUnit(unit);
    await play(keyboard, "keyboard-skip-disabled");
    await keyboard.waitUntil(() => keyboard.accessibility(selector("narrow-switch"))?.checked === "false");
    expect(probeCount(keyboard, setProbe("narrow", "narrow-audit", false, "f1"))).toBe(1);
  });

  for (const [outcome, part, name, checked] of [
    ["writing", "pending", "slow-write", true],
    ["writing-approval", "pending-enable", "slow-approval", false],
  ] as const) {
    test(`${outcome} keeps the old value and disables the busy switch`, async () => {
      const app = await openUnit(unit);
      await play(app, outcome);
      const control = selector(`${part}-switch`);
      expect(app.accessibility(control)).toMatchObject({
        role: "switch", name: `Let ${name} start on its own`, checked: String(checked), busy: true, disabled: true,
      });
      await expect(app.press(control)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, setProbe(part, name, !checked, "f1"))).toBe(1);
      expect(probeCount(app, loadProbe(part))).toBe(0);
    });
  }

  test("a failed write keeps the prior approval, re-enables the switch and shows the error", async () => {
    const app = await openUnit(unit);
    await play(app, "write-failed");
    expect(app.texts()).toContain("Could not change the triggers");
    expect(app.texts()).toContain(SAVED_WORKFLOWS_ERROR);
    expect(app.accessibility(selector("failed-toast-close"))).toMatchObject({ role: "button", name: "Close", disabled: false });
    expect(app.accessibility(selector("failed-toast-action"))).toMatchObject({ role: "button", name: "Copy", disabled: false });
    expect(app.accessibility(selector("failure-switch"))).toMatchObject({ checked: "true", busy: false, disabled: false });
    expect(probeCount(app, setProbe("failure", "failed-write", false, "f1"))).toBe(1);
    expect(probeCount(app, loadProbe("failure"))).toBe(0);
  });

  test("the failed-write notice can be dismissed", async () => {
    const app = await openUnit(unit);
    await play(app, "failure-dismissed");
    await app.waitFor(selector("failed-toast"), { state: "gone" });
    expect(app.accessibility(selector("failure-switch"))?.checked).toBe("true");
  });

  test("hover shows the switch tooltip without changing approval", async () => {
    const app = await openUnit(unit);
    expect(app.count(selector("base-switch-tip"))).toBe(0);
    await play(app, "switch-hovered");
    expect(app.texts()).toContain("Start on its own when a trigger fires");
    expect(probeCount(app, disable)).toBe(0);
  });

  test("an Arabic locale translates the switch, and the RTL frame mirrors the switch and state label", async () => {
    const app = await openUnit(unit);
    await play(app, "translated");
    expect(app.accessibility(selector("rtl-switch"))?.name.replace(/[\u2068\u2069]/g, "")).toBe("السماح لـ تدقيق ليلي بالبدء تلقائيًا");
    expect(app.layout(selector("rtl-switch"))?.x ?? Infinity).toBeLessThan(app.layout(selector("rtl-state"))?.x ?? -Infinity);
    expect(app.layout(selector("base-switch"))?.x ?? -Infinity).toBeGreaterThan(app.layout(selector("base-state"))?.x ?? Infinity);
  });
});
