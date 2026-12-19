import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { wholeFileCommentButtonStates } from "../../src/ui/whole-file-comment-button.states";
import interactions from "../../units/whole-file-comment-button/interactions.json";
import reactDark from "../../units/whole-file-comment-button/react.dark.layout.json";
import reactLight from "../../units/whole-file-comment-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "whole-file-comment-button";
const baseId = "whole-file-comment-button-base";
const label = "Die ganze Datei kommentieren";
const textSelector = `text:${label}`;

function openFixture(colorScheme: "light" | "dark" = "light") {
  return openUnit(unit, { colorScheme, clock: {} });
}

describe("WholeFileCommentButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openFixture(scheme);
      await app.waitFor(`id:${baseId}`);
      for (const { id } of wholeFileCommentButtonStates) {
        for (const part of [id, `${id}-frame`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          if (!expected) throw new Error(`React did not render ${part}`);
          expectReactBox({ id: part, height: app.layout(`id:${part}`)?.height, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: part, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
      const texts = app.texts();
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("announces the translated name and pressed state of each enabled button", async () => {
    const app = await openFixture();
    await app.waitFor(`id:${baseId}`);
    for (const { id, props } of wholeFileCommentButtonStates) {
      const button = app.accessibility(`id:${id}`);
      expect(button?.role).toBe("button");
      expect(button?.label).toBe(label);
      expect(button?.pressed === "true").toBe(props.active);
      expect(app.enabled(`id:${id}`)).toBe(true);
    }
  });

  for (const { id, steps } of interactions) {
    test(`plays ${id}`, async () => {
      const app = await openFixture();
      const target = id.endsWith("-toggled-off") ? "whole-file-comment-button-active" : baseId;
      await app.waitFor(`id:${target}`);
      expect(app.shows(textSelector)).toBe(false);

      for (const step of steps) {
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
      }

      if (id.endsWith("-hovered")) {
        await app.waitFor(textSelector);
        await app.hover(`id:${target}-frame`);
        await app.waitUntil(() => !app.shows(textSelector));
      }
      if (steps.some((step) => "key" in step && step.key === "Tab")) {
        expect(probeCount(app, `${target}:focusIn`)).toBe(1);
      }

      const activates = id.endsWith("-pressed");
      expect(probeCount(app, `${target}:onClick`)).toBe(activates || id.endsWith("-toggled-off") ? 1 : 0);
      expect(probeCount(app, `${target}:parentPress`)).toBe(0);
      expect(app.accessibility(`id:${target}`)?.pressed === "true").toBe(activates);
      for (const state of wholeFileCommentButtonStates) {
        if (state.id === target) continue;
        expect(probeCount(app, `${state.id}:onClick`)).toBe(0);
      }
    });
  }

});
