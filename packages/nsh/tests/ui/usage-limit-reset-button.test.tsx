import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { RESET_ERROR, RESET_UNCONFIRMED, RESET_UNIT, usageLimitResetButtonStates } from "../../src/ui/usage-limit-reset-button.states";
import interactions from "../../units/usage-limit-reset-button/interactions.json";
import reactDark from "../../units/usage-limit-reset-button/react.dark.layout.json";
import reactLight from "../../units/usage-limit-reset-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

const id = (part: string) => `id:${RESET_UNIT}-${part}`;
const visible = (app: App, part: string) => app.waitFor(id(part));
const gone = (app: App, part: string) => app.waitFor(id(part), { state: "gone" });

async function play(name: string) {
  const scenario = interactions.find((entry) => entry.id === `${RESET_UNIT}-${name}`);
  if (!scenario) throw new Error(`No interaction named ${name}`);
  const app = await openUnit(RESET_UNIT);
  for (const step of scenario.steps) {
    if (step.press) await app.press(`id:${step.press}`);
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
  return app;
}

function callsFor(part: string) {
  const state = usageLimitResetButtonStates.find(({ id: stateID }) => stateID === `${RESET_UNIT}-${part}`);
  if (!state) throw new Error(`No reset state named ${part}`);
  const { id: stateID, props: { provider, reset, account, machine } } = state;
  return {
    spend: `${stateID}:spend:${JSON.stringify([provider.providerId, reset, account, machine])}`,
    refresh: (invalidate: boolean) => `${stateID}:refresh:${JSON.stringify([provider.providerId, invalidate, machine])}`,
    settled: `${stateID}:settled`,
  };
}

describe("UsageLimitResetButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`shows every React button at its height and fill in ${scheme}`, async () => {
      const app = await openUnit(RESET_UNIT, { colorScheme: scheme });
      const nodes: ReferenceNode[] = react.nodes;
      for (const { id: testID } of usageLimitResetButtonStates) {
        const expected = nodes.find((node) => node.testID === testID);
        if (!expected) throw new Error(`No React button in ${testID}`);
        const selector = `id:${testID}`;
        expectReactBox({ testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { testID, height: expected.bounds.height, fill: expected.background });
      }
      const texts = app.texts();
      for (const node of nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("exposes the button name, count and disabled state", async () => {
    const app = await openUnit(RESET_UNIT);
    expect(app.accessibility(id("base"))).toMatchObject({ role: "button", name: "Use a reset now. 5-hour resets available: 1", disabled: false });
    expect(app.accessibility(id("weekly"))?.name).toBe("Use a reset now. Weekly resets available: 2");
    expect(app.accessibility(id("model"))?.name).toBe("Use a reset now. Claude Opus resets available: 1");
    expect(app.accessibility(id("empty-model"))?.name).toBe("Use a reset now.  resets available: 0");
    expect(app.accessibility(id("disabled"))).toMatchObject({ role: "button", name: "Fable resets available: 2", disabled: true });
    for (const part of ["disabled", "no-account"]) {
      await expect(app.press(id(part))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(app.count(id(`${part}-dialog`))).toBe(0);
    }
    expect(app.storage()[PROBE_KEY]).toBeUndefined();
  });

  for (const [scenario, count, use, until] of [
    ["hover", "5-hour resets available: 1", true, false],
    ["dated-tooltip", "Weekly resets available: 2", true, true],
    ["disabled-tooltip", "Fable resets available: 2", false, true],
    ["vscode-tooltip", "5-hour resets available: 1", false, false],
  ] as const) {
    test(`${scenario} shows the count and only applicable tooltip lines`, async () => {
      const app = await play(scenario);
      expect(app.texts()).toContain(count);
      expect(app.texts().includes("Use a reset now")).toBe(use);
      expect(app.texts().includes("until Tue, Mar 9, 12:30")).toBe(until);
      if (scenario === "vscode-tooltip") await expect(app.press(id("base"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    });
  }

  for (const [scenario, explanation] of [
    ["session", "Claude sets your 5-hour limit back to full right away."],
    ["weekly", "Claude sets your weekly limit back to full right away."],
    ["general", "Claude sets your limits back to full right away."],
    ["model", "Claude gives back the weekly usage you spent on Claude Opus."],
    ["empty-model", "Claude gives back the weekly usage you spent on ."],
    ["narrow", "Claude gives back the weekly usage you spent on Claude Opus Extended Thinking with the long context window."],
  ] as const) {
    test(`the ${scenario} dialog explains which limit the reset spends`, async () => {
      const app = await play(`${scenario}-dialog`);
      const part = scenario === "session" ? "base" : scenario;
      const dialog = app.accessibility("role:dialog[Use a limit reset?]");
      expect(dialog).toMatchObject({ role: "dialog", name: "Use a limit reset?", description: `${explanation} This uses one reset and can't be undone.` });
      expect(app.accessibility(id(`${part}-cancel`))).toMatchObject({ role: "button", name: "Cancel" });
      expect(app.accessibility(id(`${part}-confirm`))).toMatchObject({ role: "button", name: "Use reset" });
      expect(app.accessibility("label:Close")?.role).toBe("button");
      expect(app.storage()[PROBE_KEY]).toBeUndefined();
    });
  }

  test("shows the Arabic confirmation and preserves the full RTL model name", async () => {
    const app = await play("translated-dialog");
    expect(app.accessibility("role:dialog[هل تريد استخدام إعادة تعيين الحد؟]")?.description).toContain("نموذج طويل للاستخدام مع نافذة السياق الموسّعة");
  });

  test("Tab puts keyboard focus on the reset button", async () => {
    const app = await play("keyboard-focus");
    await app.keyboard.press("enter");
    await visible(app, "base-dialog");
  });

  for (const scenario of ["cancelled", "keyboard-cancel", "close-control", "escape"]) {
    test(`${scenario} closes without spending, refreshing or settling`, async () => {
      const app = await play(scenario);
      await gone(app, "base-dialog");
      expect(app.storage()[PROBE_KEY]).toBeUndefined();
    });
  }

  for (const [scenario, part, message, description, invalidate] of [
    ["used", "weekly", "Limit reset used", null, true],
    ["failed", "failed-request", "Couldn't use the limit reset", RESET_ERROR, false],
    ["unconfirmed", "unconfirmed-request", "Couldn't confirm the limit reset", RESET_UNCONFIRMED, true],
  ] as const) {
    test(`${scenario} reports the outcome and refreshes and settles exactly once`, async () => {
      const app = await play(scenario);
      const calls = callsFor(part);
      await app.waitUntil(() => probeCount(app, calls.settled) === 1);
      await gone(app, `${part}-dialog`);
      expect(app.texts()).toContain(message);
      if (description) expect(app.texts()).toContain(description);
      expect(probeCount(app, calls.spend)).toBe(1);
      expect(probeCount(app, calls.refresh(invalidate))).toBe(1);
      expect(probeCount(app, calls.refresh(!invalidate))).toBe(0);
      expect(app.accessibility(id(part))?.disabled).toBe(false);
    });
  }

  test("blocks a second spend while pending and re-enables the control after settlement", async () => {
    const app = await play("pending");
    const calls = callsFor("pending-request");
    await gone(app, "pending-request-dialog");
    await expect(app.press(id("pending-request"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, calls.spend)).toBe(1);
    expect(probeCount(app, calls.settled)).toBe(0);
    await app.press(id("release"));
    await visible(app, "toast");
    await app.waitUntil(() => probeCount(app, calls.settled) === 1);
    expect(probeCount(app, calls.spend)).toBe(1);
    expect(probeCount(app, calls.refresh(true))).toBe(1);
    expect(app.accessibility(id("pending-request"))?.disabled).toBe(false);
  });
});
