import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";
import type { App } from "nsh/test";

import { assistantTurnFooterStates } from "../../src/ui/assistant-turn-footer.states";
import interactions from "../../units/assistant-turn-footer/interactions.json";
import reactDark from "../../units/assistant-turn-footer/react.dark.layout.json";
import reactLight from "../../units/assistant-turn-footer/react.light.layout.json";
import { isEmptyInBoth } from "../helpers/empty-box";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...assistantTurnFooterStates];
const id = (name: string) => `assistant-turn-footer-${name}`;

async function play(app: App, suffix: string) {
  const scene = interactions.find((entry) => entry.id === id(suffix));
  if (!scene) throw new Error(`Missing interaction: ${suffix}`);
  for (const step of scene.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
  }
}

describe("AssistantTurnFooter", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("assistant-turn-footer", { colorScheme: scheme });
      for (const state of states) {
        const stateID = state.id;
        const parts = [stateID, `${stateID}-frame`, `${stateID}-facts`, `${stateID}-${state.isTouchContext || state.alwaysShowMessageActions ? "more" : "actions"}`];
        for (const part of parts) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          if (!expected) throw new Error(`Missing React layout for ${part}`);
          if (isEmptyInBoth(app, part, expected)) continue;
          expect(app.count(`id:${part}`)).toBe(1);
          expectReactBox({ id: part, height: app.layout(`id:${part}`)?.height, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: part, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("assistant-turn-footer");
    expectReactTexts(app, reactLight.nodes);
  });

  test("a narrow footer keeps the model's name and drops the effort and the agent, as React does", async () => {
    const app = await openUnit("assistant-turn-footer");
    const narrow = id("narrow");
    const shown = () => ["effort", "agent", "duration"].filter((part) => app.count(`id:${narrow}-${part}`) === 1);
    const drawn = ["effort", "agent", "duration"].filter((part) => reactLight.nodes.some((node: { testID: string | null }) => node.testID === `${narrow}-${part}`
      && node.bounds.width > 0));
    expect(drawn).toEqual(["duration"]);
    expect(shown()).toEqual(drawn);
    expect(app.texts()).toContain("A model with a remarkably long display name from a custom provider");
  });

  test("the facts show the model, its effort, the agent and the duration", async () => {
    const app = await openUnit("assistant-turn-footer");
    const texts = app.texts();
    expect(texts).toContain("Claude Sonnet 5.5");
    expect(texts).toContain("/ high");
    expect(texts).toContain("build");
    expect(texts).toContain("1m 12s");
    expect(app.count(`id:${id("duration-only")}-model`)).toBe(0);
    expect(app.count(`id:${id("duration-only")}-agent`)).toBe(0);
  });

  test("on desktop the message's own action buttons show; on touch a More actions button opens the sheet", async () => {
    const app = await openUnit("assistant-turn-footer");
    expect(app.shows(`id:${id("base")}-action-copy`)).toBe(true);
    expect(app.count(`id:${id("base")}-more`)).toBe(0);
    expect(app.count(`id:${id("touch")}-action-copy`)).toBe(0);
    const more = app.accessibility(`id:${id("touch")}-more`);
    expect({ role: more?.role, name: more?.name }).toEqual({ role: "button", name: "More actions" });
    await play(app, "touch-sheet");
    expect(probeCount(app, `sheet:${id("touch")}:open`)).toBe(1);
    expect(app.count(`id:${id("touch")}-sheet-timestamp`)).toBe(1);
    expect(app.texts()).toContain("Dec 10, 2026, 14:05");
  });

  test("a sheet action closes the sheet and runs once; a disabled one does nothing", async () => {
    const app = await openUnit("assistant-turn-footer");
    await play(app, "touch-sheet");
    const fork = `id:${id("touch")}-sheet-fork`;
    expect(app.accessibility(fork)).toMatchObject({ role: "button", name: "Fork from here", disabled: true });
    await expect(app.press(fork)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `select:${id("touch")}:fork`)).toBe(0);
    await app.press(`id:${id("touch")}-sheet-copy`);
    expect(probeCount(app, `select:${id("touch")}:copy`)).toBe(1);
    expect(probeCount(app, `sheet:${id("touch")}:closed`)).toBe(1);
  });

  test("an open action menu keeps the desktop action group shown without hover", async () => {
    const app = await openUnit("assistant-turn-footer", {}, { actionMenuOpen: "true" });
    expect(app.viewStyle(`id:${id("base")}-actions`)?.opacity).toBe(1);
    await app.press(`id:${id("base")}-action-copy`);
    expect(probeCount(app, `action:${id("base")}:copy`)).toBe(1);
  });

  test("the desktop hover reveals the action group and the duration displays its timestamp tooltip", async () => {
    const app = await openUnit("assistant-turn-footer");
    const actions = `id:${id("base")}-actions`;
    expect(app.viewStyle(actions)?.opacity).toBe(0);
    await play(app, "base-hover");
    expect(app.viewStyle(actions)?.opacity).toBe(1);
    await play(app, "base-copy");
    expect(probeCount(app, `action:${id("base")}:copy`)).toBe(1);
    await play(app, "base-timestamp");
    expect(app.texts()).toContain("Dec 10, 2026, 14:05");
  });

  test("Escape dismisses without selecting, while Copy dismisses and selects once", async () => {
    const app = await openUnit("assistant-turn-footer");
    await play(app, "touch-escape");
    expect(probeCount(app, `sheet:${id("touch")}:closed`)).toBe(1);
    expect(probeCount(app, `select:${id("touch")}:copy`)).toBe(0);
    await play(app, "touch-copy");
    expect(probeCount(app, `select:${id("touch")}:copy`)).toBe(1);
  });

  test("always-show uses the sheet on desktop and a missing timestamp leaves its header out", async () => {
    const app = await openUnit("assistant-turn-footer");
    await play(app, "always-actions-open");
    expect(app.count(`id:${id("always-actions")}-sheet-timestamp`)).toBe(0);
    expect(app.count(`id:${id("always-actions")}-action-copy`)).toBe(0);
  });

  test("only the finished last assistant outside mini-chat shows changed files", async () => {
    const app = await openUnit("assistant-turn-footer");
    expect(app.count(`id:${id("changes")}-changes`)).toBe(1);
    for (const state of ["mini", "not-last", "always-actions"]) expect(app.count(`id:${id(state)}-changes`)).toBe(0);
    expect(app.count(`id:${id("no-grouping")}-changed-file-file-0`)).toBe(0);
    await play(app, "changed-file");
    expect(probeCount(app, "diff:packages/ui/src/components/chat/message/body/AssistantTurnFooter.tsx:latest")).toBe(1);
  });
});
