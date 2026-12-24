import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { baseId, chatErrorBoundaryStates, sessionActions } from "../../src/ui/chat-error-boundary.states";
import interactions from "../../units/chat-error-boundary/interactions.json";
import reactDark from "../../units/chat-error-boundary/react.dark.layout.json";
import reactLight from "../../units/chat-error-boundary/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const unit = "chat-error-boundary";
const HINT_LINE = 16;
const card = `id:${baseId}`;
const chat = `id:${baseId}-chat`;
const reset = `id:${baseId}-reset`;
const summary = `id:${baseId}-details-summary`;
const trace = `id:${baseId}-details-trace`;
const [repair, healthy, broken] = sessionActions;

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id }) => id === `${unit}-${name}`);
  if (!interaction) throw new Error(`Unknown chat error boundary interaction: ${name}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
  }
}

function expectRecovered(app: App, sessionId: string) {
  expect(app.accessibility(chat)?.name).toBe(`Chat ${sessionId}: 0`);
  expect(app.shows(card)).toBe(false);
  expect(app.shows(trace)).toBe(false);
  expect(probeCount(app, "chat-mounted")).toBe(1);
}

describe("ChatErrorBoundary", () => {
  const references: ReadonlyArray<readonly ["light" | "dark", { nodes: (ReferenceNode & { text: string | null })[] }]> = [
    ["light", reactLight],
    ["dark", reactDark],
  ];

  for (const [scheme, react] of references) {
    test(`every state takes React's height, fill and text (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const cards = chatErrorBoundaryStates.filter(({ error }) => error !== undefined).map(({ id }) => id);
      const wrapped = cards.flatMap((id) => [id, `${id}-hint`]);
      expectHeightsAndFills(app, react, react.nodes.map(({ testID }) => testID).filter((id) => !wrapped.includes(id)));
      for (const id of cards) {
        const hint = react.nodes.find(({ testID }) => testID === `${id}-hint`);
        expect(app.layout(`id:${id}-hint`)?.width).toBe(hint?.bounds.width);
        const lines = expectReactHeightAroundLines(app, react.nodes, `${id}-hint`, { lines: [HINT_LINE] });
        expectReactHeightAroundLines(app, react.nodes, id, { inside: [lines] });
        for (const part of [id, `${id}-hint`]) {
          const fill = react.nodes.find(({ testID }) => testID === part)?.background;
          expectReactBox({ id: part, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, { id: part, fill });
        }
      }
      for (const { id } of chatErrorBoundaryStates) {
        expect(app.count(`id:${id}`)).toBe(react.nodes.some((node) => node.testID === id) ? 1 : 0);
      }
      const texts = app.texts();
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });

    test(`the summary takes React's hover fill (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await play(app, "summary-hover");
      const expected = react.nodes.find((node) => node.testID === `${baseId}-details-summary`);
      expectReactBox({ id: `${baseId}-details-summary`, hover: app.viewStyle(summary)?.backgroundColor ?? null }, {
        id: `${baseId}-details-summary`, hover: expected?.states?.hover?.background,
      });
    });
  }

  test("the fallback actions have accessible names and disclosure state", async () => {
    const app = await openUnit(unit);
    for (const state of chatErrorBoundaryStates) {
      if (state.error === undefined) continue;
      expect(app.accessibility(`id:${state.id}-reset`)).toMatchObject({
        role: "button", name: state.texts?.resetAction ?? "Reset Chat", disabled: false,
      });
      const disclosure = `id:${state.id}-details-summary`;
      if (state.error === false) {
        expect(app.shows(disclosure)).toBe(false);
        continue;
      }
      expect(app.accessibility(disclosure)).toMatchObject({
        role: "button", name: state.texts?.detailsSummary ?? "Error details", expanded: state.detailsOpen ?? false, disabled: false,
      });
    }
  });

  test("a press reveals the thrown error and another press closes it", async () => {
    const app = await openUnit(unit);
    expect(app.shows(chat)).toBe(false);
    expect(app.shows(trace)).toBe(false);
    await play(app, "open-details");
    expect(app.accessibility(summary)?.expanded).toBe(true);
    expect(app.texts()).toContain("Error: Failed A");
    await app.press(summary);
    expect(app.accessibility(summary)?.expanded).toBe(false);
    expect(app.shows(trace)).toBe(false);
  });

  test("Tab reaches the summary, Space opens it and Enter closes it", async () => {
    const app = await openUnit(unit);
    await play(app, "toggle-details-by-keyboard");
    expect(app.accessibility(summary)?.expanded).toBe(false);
    expect(app.shows(trace)).toBe(false);
  });

  test("a failed session stays latched when just its children recover", async () => {
    const app = await openUnit(unit);
    await app.press(`id:${repair.id}`);
    expect(probeCount(app, repair.id)).toBe(1);
    expect(probeCount(app, "chat-failed")).toBe(1);
    expect(app.shows(card)).toBe(true);
    expect(app.shows(chat)).toBe(false);
    await play(app, "open-details");
    expect(app.texts()).toContain("Error: Failed A");
  });

  test("Reset Chat retries the repaired session exactly once", async () => {
    const app = await openUnit(unit);
    await play(app, "reset-chat");
    expectRecovered(app, "A");
    expect(probeCount(app, repair.id)).toBe(1);
    expect(probeCount(app, "chat-failed")).toBe(1);
  });

  test("Enter on Reset Chat retries once and a persistent failure stays visible", async () => {
    const app = await openUnit(unit);
    await play(app, "retry-by-keyboard");
    expect(app.shows(card)).toBe(true);
    expect(app.shows(chat)).toBe(false);
    expect(probeCount(app, "chat-failed")).toBe(2);
  });

  test("switching away from a failed session renders a healthy session", async () => {
    const app = await openUnit(unit);
    await play(app, "switch-to-healthy");
    expectRecovered(app, "B");
    expect(probeCount(app, healthy.id)).toBe(1);
    expect(probeCount(app, "chat-failed")).toBe(1);
  });

  test("switching away from a failed session catches the next session's own error", async () => {
    const app = await openUnit(unit);
    await play(app, "switch-to-failing");
    expect(app.texts()).toContain("Session: B");
    expect(app.texts()).toContain("Error: Failed B");
    expect(app.shows(chat)).toBe(false);
    expect(probeCount(app, broken.id)).toBe(1);
    expect(probeCount(app, "chat-failed")).toBe(2);
  });

  test("a fresh failure on a healthy-to-failing switch is never retried", async () => {
    const app = await openUnit(unit, {}, { initialSession: "healthy" });
    expectRecovered(app, "A");
    await play(app, "switch-to-failing");
    expect(app.texts()).toContain("Session: B");
    expect(app.texts()).toContain("Error: Failed B");
    expect(app.shows(chat)).toBe(false);
    expect(probeCount(app, broken.id)).toBe(1);
    expect(probeCount(app, "chat-failed")).toBe(1);
  });

  test("switching between healthy sessions preserves the mounted child's state", async () => {
    const app = await openUnit(unit, {}, { initialSession: "healthy" });
    await app.press(chat);
    expect(app.accessibility(chat)?.name).toBe("Chat A: 1");
    expect(probeCount(app, "chat-incremented")).toBe(1);
    await app.press(`id:${healthy.id}`);
    expect(app.accessibility(chat)?.name).toBe("Chat B: 1");
    expect(probeCount(app, healthy.id)).toBe(1);
    expect(probeCount(app, "chat-mounted")).toBe(1);
    expect(probeCount(app, "chat-failed")).toBe(0);
  });
});
