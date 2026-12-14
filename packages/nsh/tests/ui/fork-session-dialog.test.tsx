import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/fork-session-dialog/react.dark.layout.json";
import reactLight from "../../units/fork-session-dialog/react.light.layout.json";
import { FORK_SESSION_DIALOG_ID, FORK_SESSION_FRAME } from "../../src/ui/fork-session-dialog.states";
import { t } from "../../src/lib/i18n";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";

const ID = FORK_SESSION_DIALOG_ID;
const frame = { width: FORK_SESSION_FRAME.width, height: FORK_SESSION_FRAME.height };

describe("ForkSessionDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part has React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("fork-session-dialog", { ...frame, colorScheme: scheme });
      expectHeightsAndFills(app, react);
    });
  }

  test("Send forks with the current model, effort and agent", async () => {
    const app = await openUnit("fork-session-dialog", frame);
    await app.press(`id:${ID}-send`);
    expect(probeCount(app, "confirm:openai/gpt-5.5:high:build:false")).toBe(1);
  });

  test("empty instructions disable Send", async () => {
    const app = await openUnit("fork-session-dialog", frame);
    await app.clear(`id:${ID}-instructions`);
    expect(app.enabled(`id:${ID}-send`)).toBe(false);
  });

  test("running as a goal swaps the default instructions and back", async () => {
    const app = await openUnit("fork-session-dialog", frame);
    const before = app.value(`id:${ID}-instructions`);
    await app.press(`id:${ID}-goal-label`);
    const goal = app.value(`id:${ID}-instructions`);
    expect(goal === before).toBe(false);
    await app.press(`id:${ID}-goal-label`);
    expect(app.value(`id:${ID}-instructions`)).toBe(before);
  });

  test("the goal choice reaches the fork", async () => {
    const app = await openUnit("fork-session-dialog", frame);
    await app.press(`id:${ID}-goal`);
    await app.press(`id:${ID}-send`);
    expect(probeCount(app, "confirm:openai/gpt-5.5:high:build:true")).toBe(1);
  });

  test("mod+Return sends", async () => {
    const app = await openUnit("fork-session-dialog", frame);
    await app.keyboard.press("mod+enter");
    expect(probeCount(app, "confirm:openai/gpt-5.5:high:build:false")).toBe(1);
  });

  test("Cancel closes once", async () => {
    const app = await openUnit("fork-session-dialog", frame);
    await app.press(`id:${ID}-cancel`);
    expect(probeCount(app, "onOpenChange:false")).toBe(1);
  });
  test("a git folder offers a worktree, and the choice reaches the fork", async () => {
    const app = await openUnit("fork-session-dialog", frame);
    expect(app.accessibility(`id:${ID}-worktree`)?.checked).toBe("false");
    await app.press(`id:${ID}-worktree-label`);
    expect(app.accessibility(`id:${ID}-worktree`)?.checked).toBe("true");
    await app.press(`id:${ID}-send`);
    expect(probeCount(app, "worktree:true")).toBe(1);
  });

  test("instructions the user wrote stay when the goal is toggled, and reach the fork", async () => {
    const app = await openUnit("fork-session-dialog", frame);
    await app.clear(`id:${ID}-instructions`);
    await app.type(`id:${ID}-instructions`, "Only fix the tests");
    await app.press(`id:${ID}-goal`);
    expect(app.value(`id:${ID}-instructions`)).toBe("Only fix the tests");
    await app.press(`id:${ID}-send`);
    expect(probeCount(app, "instructions:Only fix the tests")).toBe(1);
    expect(probeCount(app, "confirm:openai/gpt-5.5:high:build:true")).toBe(1);
  });

  test("while it is sending, Send says so and nothing takes a press", async () => {
    const app = await openUnit("fork-session-dialog", frame, { submitting: "true" });
    expect(app.texts()).toContain(t("rightSidebar.contextNotesTodo.sendDialog.actions.sending"));
    expect(app.enabled(`id:${ID}-send`)).toBe(false);
    expect(app.enabled(`id:${ID}-cancel`)).toBe(false);
    await app.keyboard.press("mod+enter");
    await app.keyboard.press("escape");
    expect(probeCount(app, "confirm:openai/gpt-5.5:high:build:false")).toBe(0);
    expect(probeCount(app, "onOpenChange:false")).toBe(0);
  });

  test("VS Code offers neither the worktree nor the goal", async () => {
    const app = await openUnit("fork-session-dialog", frame, { vscode: "true" });
    expect(app.count(`id:${ID}-worktree`)).toBe(0);
    expect(app.count(`id:${ID}-goal`)).toBe(0);
    await app.press(`id:${ID}-send`);
    expect(probeCount(app, "worktree:false")).toBe(1);
    expect(probeCount(app, "confirm:openai/gpt-5.5:high:build:false")).toBe(1);
  });

  test("a model without efforts sends no effort", async () => {
    const app = await openUnit("fork-session-dialog", frame, { model: "mini" });
    await app.press(`id:${ID}-send`);
    expect(probeCount(app, "confirm:openai/gpt-5.5-mini::build:false")).toBe(1);
  });

  test("Escape closes the dialog once", async () => {
    const app = await openUnit("fork-session-dialog", frame);
    await app.keyboard.press("escape");
    expect(probeCount(app, "onOpenChange:false")).toBe(1);
  });
});
