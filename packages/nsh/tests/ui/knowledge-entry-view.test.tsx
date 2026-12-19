import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { knowledgeEntryViewStates } from "../../src/ui/knowledge-entry-view.states";
import interactions from "../../units/knowledge-entry-view/interactions.json";
import reactDark from "../../units/knowledge-entry-view/react.dark.layout.json";
import reactLight from "../../units/knowledge-entry-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "knowledge-entry-view";
const base = `${unit}-base`;
const back = `id:${base}-back`;
const tip = `id:${base}-back-tooltip`;
const rtl = `${unit}-rtl`;
const standalone = `${unit}-standalone`;
const editor = `${unit}-hidden-back-editor`;

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text?: string | null;
};

async function openState(state: string, platform: "linux" | "ios" = "linux") {
  return openUnit(unit, { platform, clock: {} }, { state });
}

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    if ("type" in step && step.type && step.text !== undefined) await app.type(`id:${step.type}`, step.text);
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("KnowledgeEntryView", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height, fill and text (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const nodes: readonly ReferenceNode[] = react.nodes;
      for (const { id } of knowledgeEntryViewStates) {
        for (const part of [id, `${id}-frame`]) {
          const expected = nodes.find((node) => node.testID === part);
          expect(expected).toBeDefined();
          expect(app.count(`id:${part}`)).toBe(1);
          expectReactBox({ id: part, height: app.layout(`id:${part}`)?.height, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: part, height: expected?.bounds.height, fill: expected?.background,
          });
        }
      }
      const texts = app.texts();
      for (const node of nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("names both Back buttons and preserves the toolbar and editor slots", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(back)).toMatchObject({ role: "button", name: "Back to notes" });
    expect(app.accessibility(`id:${standalone}`)).toMatchObject({ role: "button", name: "Back to memory" });
    expect(app.accessibility(`id:${rtl}-back`)).toMatchObject({ role: "button", name: "العودة إلى الملاحظات" });
    expect(app.accessibility(`id:${base}-action`)).toMatchObject({ role: "button", name: "Open the message this note came from" });
    expect(app.accessibility(`id:${editor}`)?.name).toBe("Note text");
    expect(app.count(`id:${unit}-hidden-back-back`)).toBe(0);
    expect(app.count(`id:${unit}-empty-meta`)).toBe(0);
    expect(app.count(`id:${unit}-empty-body`)).toBe(0);
    expect(app.count(`id:${unit}-wide-action`)).toBe(0);
    expect(app.layout(`id:${unit}-wide`)?.width).toBe(768);
  });

  test("pressing a disabled slotted action does not activate it or close the entry", async () => {
    const app = await openState(rtl);
    const disabled = `id:${rtl}-action`;
    expect(app.accessibility(disabled)?.role).toBe("button");
    expect(app.accessibility(disabled)?.name).toBe("فتح الرسالة التي أُخذت منها هذه الملاحظة");
    expect(app.enabled(disabled)).toBe(false);
    await expect(app.press(disabled)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${rtl}-action`)).toBe(0);
    expect(probeCount(app, `${rtl}-close`)).toBe(0);
    expect(app.shows(`id:${rtl}`)).toBe(true);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openState(from);
      await play(app, steps);

      const closes = steps.some((step) => step.waitFor === `${from}-returned`);
      expect(probeCount(app, `${from}-close`)).toBe(closes ? 1 : 0);
      expect(app.shows(`id:${from}`)).toBe(!closes);
      expect(app.shows(`id:${from}-returned`)).toBe(closes);
      const activatesAction = id === `${unit}-action-then-escape` || id === `${unit}-action-press`;
      expect(probeCount(app, `${from}-action`)).toBe(activatesAction ? 1 : 0);

      if (id === `${unit}-hover` || id === `${unit}-keyboard-focus`) {
        const trigger = app.layout(back);
        const popup = app.layout(tip);
        expect(popup?.y).toBe((trigger?.y ?? 0) + (trigger?.height ?? 0) + 6);
        expect(app.texts()).toContain("Back to notes");
        const hasFocusFill = Boolean(app.viewStyle(back)?.backgroundColor);
        expect(hasFocusFill).toBe(id === `${unit}-keyboard-focus`);
      }
      if (id === `${unit}-rtl-hover`) expect(app.texts()).toContain("العودة إلى الملاحظات");
      if (id === `${unit}-dismiss-tooltip`) {
        await app.waitUntil(() => !app.shows(tip));
        await app.keyboard.press("escape");
        expect(probeCount(app, `${from}-close`)).toBe(1);
      }
    });
  }

  test("a touch hold reveals the label until 1.6 s after release", async () => {
    const app = await openState(base, "ios");
    await app.touch([{ id: 1, actions: [{ type: "down", target: back }] }]);
    await app.wait(600);
    await app.waitFor(tip);
    expect(probeCount(app, `${base}-close`)).toBe(0);
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
    await app.wait(1900);
    expect(app.shows(tip)).toBe(false);
    await app.press(back);
    expect(probeCount(app, `${base}-close`)).toBe(1);
  });
});
