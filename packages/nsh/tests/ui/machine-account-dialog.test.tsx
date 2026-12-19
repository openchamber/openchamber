import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { accountFixtureFrames, MACHINE_ACCOUNT_UNIT, machineAccountDialogStates } from "../../src/ui/machine-account-dialog.states";
import interactions from "../../units/machine-account-dialog/interactions.json";
import reactDark from "../../units/machine-account-dialog/react.dark.layout.json";
import reactLight from "../../units/machine-account-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceDump = {
  nodes: Array<{ testID: string; bounds: { height: number }; background: string | null; text?: string | null }>;
};

const unit = MACHINE_ACCOUNT_UNIT;
const selector = (id: string) => `id:${id}`;
const matrix = accountFixtureFrames();

function openCase(id: string) {
  const state = machineAccountDialogStates.find((candidate) => candidate.id === id);
  if (!state) throw new Error(`Unknown machine account state: ${id}`);
  return openUnit(unit, { width: 640, height: state.height }, { case: id });
}

function namedButton(app: App, id: string, name: string) {
  const control = app.accessibility(selector(id));
  expect(control?.role).toBe("button");
  expect(control?.name).toBe(name);
}

async function waitForMatrixTranslation(app: App, react: ReferenceDump) {
  const title = react.nodes.find((node) => node.testID === `${unit}-idle-title`)?.text;
  if (!title) throw new Error("The reference fixture has no idle dialog title.");
  await app.waitFor(`text:${title}`);
}

const expectedCalls = new Map<string, readonly string[]>(Object.entries({
  started: ["start"],
  retried: ["start"],
  "approval-opened": ["approval:https://example.test/approve?fixture=1"],
  "match-confirmed": ["match"],
  "match-rejected": ["match"],
  "cancel-closed": [`cancel:${unit}-consent`, "close"],
  "close-button-dismissed": ["close"],
  "escape-dismissed": ["close"],
  "keyboard-started": ["start"],
  "done-dismissed": ["close"],
  "approval-hover": [],
}));

describe("MachineAccountDialog", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height and fill in ${scheme}`, async () => {
      const react: ReferenceDump = reference;
      const app = await openUnit(unit, { width: matrix.width, height: matrix.height, colorScheme: scheme });
      await waitForMatrixTranslation(app, react);
      for (const { id } of machineAccountDialogStates) {
        const expected = react.nodes.find((node) => node.testID === id);
        expect(expected?.testID).toBe(id);
        expectReactBox({ id, height: app.layout(selector(id))?.height, fill: app.viewStyle(selector(id))?.backgroundColor ?? null }, { id, height: expected?.bounds.height, fill: expected?.background });
      }
    });
  }

  test("shows the React reference texts", async () => {
    const react: ReferenceDump = reactLight;
    const app = await openUnit(unit, { width: matrix.width, height: matrix.height });
    await waitForMatrixTranslation(app, react);
    const text = app.texts().join("\n").replace(/\s+/g, " ");
    for (const node of react.nodes) {
      if (node.text && !node.testID.endsWith("-close")) expect(text).toContain(node.text.replace(/\s+/g, " ").trim());
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openCase(interaction.from);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(selector(step.press));
        if ("hover" in step && step.hover) await app.hover(selector(step.hover));
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
      }
      const calls = expectedCalls.get(interaction.id.slice(unit.length + 1));
      if (!calls) throw new Error(`Missing call assertions for ${interaction.id}`);
      for (const call of calls) expect(probeCount(app, `${interaction.from}:${call}`)).toBe(1);
      for (const call of ["close", "start", "match", `cancel:${interaction.from}`, "approval:https://example.test/approve?fixture=1"]) {
        if (!calls.includes(call)) expect(probeCount(app, `${interaction.from}:${call}`)).toBe(0);
      }
    });
  }

  test("waiting on the target, a decline and a timeout each explain what happened", async () => {
    const waiting = await openCase(`${unit}-consent`);
    expect(waiting.texts()).toContain("Confirm on Workshop: open OpenChamber there and choose Allow.");

    for (const [state, explanation] of [
      ["declined", "The setup was declined on that computer."],
      ["timeout", "Nobody answered on that computer within 10 minutes. Start again and choose Allow there."],
    ] as const) {
      const app = await openCase(`${unit}-${state}`);
      expect(app.count(selector(`${unit}-${state}-consent`))).toBe(0);
      expect(app.texts()).toContain(explanation);
      namedButton(app, `${unit}-${state}-start`, "Try again");
    }
  });

  test("the dialog and every control have a role and a label", async () => {
    const idle = await openCase(`${unit}-idle`);
    const dialog = idle.accessibility("role:dialog");
    expect(dialog?.name).toBe("Add Workshop to your account");
    expect(dialog?.description).toBe("The machine signs in to your account, gets its keys from this computer, and takes your settings, library and API keys.");
    expect(idle.accessibility(selector(`${unit}-idle-title`))?.role).toBe("header");
    namedButton(idle, `${unit}-idle-close`, "Close");
    namedButton(idle, `${unit}-idle-cancel`, "Close");
    namedButton(idle, `${unit}-idle-start`, "Add");
    for (const [state, control, name] of [
      ["consent", "cancel", "Cancel"],
      ["sign-in-code", "approval", "Open approval page"],
      ["keys-match", "match", "I picked it"],
      ["done", "done", "Done"],
    ] as const) {
      namedButton(await openCase(`${unit}-${state}`), `${unit}-${state}-${control}`, name);
    }
  });

  test("starting disables Add and Tab skips it", async () => {
    const id = `${unit}-starting`;
    const app = await openCase(id);
    namedButton(app, `${id}-start`, "Add");
    expect(app.accessibility(selector(`${id}-start`))?.disabled).toBe(true);
    await expect(app.press(selector(`${id}-start`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitFor(selector(`${id}-closed`));
    expect(probeCount(app, `${id}:start`)).toBe(0);
    expect(probeCount(app, `${id}:close`)).toBe(1);
    expect(probeCount(app, `${id}:cancel:${id}`)).toBe(0);
  });

  test("the footer Close, backdrop and a failed cancellation all dismiss the dialog", async () => {
    const idle = await openCase(`${unit}-idle`);
    await idle.press(selector(`${unit}-idle-cancel`));
    expect(probeCount(idle, `${unit}-idle:close`)).toBe(1);
    expect(probeCount(idle, `${unit}-idle:cancel:${unit}-idle`)).toBe(0);

    const running = await openCase(`${unit}-consent`);
    await running.press(selector(`${unit}-consent-backdrop`), { position: { x: 8, y: 8 } });
    expect(probeCount(running, `${unit}-consent:close`)).toBe(1);
    expect(probeCount(running, `${unit}-consent:cancel:${unit}-consent`)).toBe(0);

    const failure = await openCase(`${unit}-match-error`);
    await failure.press(selector(`${unit}-match-error-cancel`));
    expect(probeCount(failure, `${unit}-match-error:cancel:${unit}-match-error`)).toBe(1);
    expect(probeCount(failure, `${unit}-match-error:close`)).toBe(1);
  });

  test("approval falls back to the base URL, and no button appears without one", async () => {
    const fallback = await openCase(`${unit}-sign-in-fallback`);
    await fallback.press(selector(`${unit}-sign-in-fallback-approval`));
    expect(probeCount(fallback, `${unit}-sign-in-fallback:approval:https://example.test/approve`)).toBe(1);

    const noUrl = await openCase(`${unit}-sign-in-no-url`);
    expect(noUrl.texts()).toContain("ABC-123");
    expect(noUrl.count(selector(`${unit}-sign-in-no-url-approval`))).toBe(0);
  });
});
