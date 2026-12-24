import { expectReactBox } from "../helpers/react-box";
import { describe, expect, open, test } from "nsh/test";

import { inlineCommentCardStates } from "../../src/ui/inline-comment-card.states";
import interactions from "../../units/inline-comment-card/interactions.json";
import reactDark from "../../units/inline-comment-card/react.dark.layout.json";
import reactLight from "../../units/inline-comment-card/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

const unit = "inline-comment-card";
const first = `${unit}-long-lines`;
const selector = (id: string) => `id:${id}`;

describe("InlineCommentCard", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of inlineCommentCardStates) {
        const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
        expect(expected).toBeDefined();
        const box = app.layout(selector(id));
        expect(box).not.toBeNull();
        expectReactBox({ id: expected?.testID, height: box?.height }, { id: expected?.testID, height: expected.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(selector(id))?.backgroundColor ?? null }, { id, fill: expected.background });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    const nodes: ReferenceNode[] = reactLight.nodes;
    for (const { testID, text } of nodes) {
      if (!text) continue;
      // React leaves 5.6 px for this name. The test font is wider and leaves none, so only its name can be read.
      if (testID === `${unit}-narrow-file`) expect(app.accessibility(selector(`${unit}-narrow`))?.name).toContain(text);
      else expect(texts).toContain(text);
    }
  });

  test("names both actions and exposes the disclosure only for long comments", async () => {
    const app = await openUnit(unit);
    for (const { id } of inlineCommentCardStates) {
      expect(app.accessibility(selector(`${id}-edit`))).toMatchObject({ role: "button", name: "Edit comment" });
      expect(app.accessibility(selector(`${id}-delete`))).toMatchObject({ role: "button", name: "Delete comment" });
    }
    for (const name of ["long-lines", "long-text", "rtl"]) {
      expect(app.accessibility(selector(`${unit}-${name}-toggle`))).toMatchObject({ role: "button", name: "Show more", expanded: false });
    }
    expect(app.accessibility(selector(`${unit}-expanded-toggle`))).toMatchObject({ role: "button", name: "Show less", expanded: true });
    for (const name of ["base", "empty", "narrow", "capped", "editor-width"]) {
      expect(app.shows(selector(`${unit}-${name}-toggle`))).toBe(false);
    }
  });

  test("uses the visible editor width only when no explicit cap is given", async () => {
    const app = await openUnit(unit);
    expect(app.layout(selector(`${unit}-capped`))?.width).toBe(200);
    expect(app.layout(selector(`${unit}-editor-width`))?.width).toBe(240);
    expect(app.layout(selector(`${unit}-base`))?.width).toBe(360);
    expect(app.layout(selector(`${unit}-narrow`))?.width).toBe(156);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit, { clock: {} });
      const body = selector(`${from}-body`);
      const previousHeight = app.layout(body)?.height ?? 0;
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(selector(step.press));
        if ("hover" in step && step.hover) await app.hover(selector(step.hover));
        if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
      }
      const keyboardActions = id === `${unit}-keyboard-actions`;
      expect(probeCount(app, `${from}:onEdit`)).toBe(Number(id === `${unit}-after-edit` || keyboardActions));
      expect(probeCount(app, `${from}:onDelete`)).toBe(Number(id === `${unit}-after-delete` || keyboardActions));
      if (id === `${unit}-after-expand` || id === `${unit}-keyboard-expand` || keyboardActions) {
        expect(app.accessibility(selector(`${from}-toggle`))).toMatchObject({ name: "Show less", expanded: true });
        expect(app.layout(body)?.height ?? 0).toBeGreaterThan(previousHeight);
      }
      if (id === `${unit}-after-collapse`) {
        expect(app.accessibility(selector(`${from}-toggle`))).toMatchObject({ name: "Show more", expanded: false });
        expect(app.layout(body)?.height ?? 0).toBeLessThan(previousHeight);
      }
      if (id === `${unit}-tooltip-dismissed`) {
        await app.waitUntil(() => !app.shows(selector(`${from}-edit-tooltip`)));
      }
    });
  }

  test("holding a touch shows the action's label without running it", async () => {
    const app = await open("../../harness/Harness.tsx", { platform: "ios", clock: {}, host: { params: { unit } } });
    await app.longPress(selector(`${first}-edit`));
    expect(app.shows(selector(`${first}-edit-tooltip`))).toBe(true);
    expect(probeCount(app, `${first}:onEdit`)).toBe(0);
    await app.clock?.runFor(1800);
    expect(app.shows(selector(`${first}-edit-tooltip`))).toBe(false);
  });
});
