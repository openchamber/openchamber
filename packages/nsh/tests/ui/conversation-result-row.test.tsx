import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { conversationResultRowStates } from "../../src/ui/conversation-result-row.states";
import reactDark from "../../units/conversation-result-row/react.dark.layout.json";
import reactLight from "../../units/conversation-result-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const parts = ["title-action", "title", "age", "meta", "excerpt-action", "more-matches"];

describe("ConversationResultRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("conversation-result-row", { colorScheme: scheme });
      const ids = conversationResultRowStates.flatMap(({ id }) => [id, ...parts.map((part) => `${id}-${part}`)]);
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("conversation-result-row");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("each of the row's three actions calls its own handler once", async () => {
    const app = await openUnit("conversation-result-row");
    const id = "conversation-result-row-base";
    await app.press(`id:${id}-title-action`);
    await app.press(`id:${id}-excerpt-action`);
    await app.press(`id:${id}-more-matches`);
    expect([probeCount(app, `${id}:onOpen`), probeCount(app, `${id}:onOpenExcerpt`), probeCount(app, `${id}:onShowMoreMatches`)]).toEqual([1, 1, 1]);
  });

  test("the actions are buttons, and the more-matches count is named by the conversation", async () => {
    const app = await openUnit("conversation-result-row");
    const id = "conversation-result-row-base";
    expect(app.accessibility(`id:${id}-title-action`)?.role).toBe("button");
    expect(app.accessibility(`id:${id}-excerpt-action`)?.role).toBe("button");
    const more = app.accessibility(`id:${id}-more-matches`);
    expect(more?.role).toBe("button");
    expect(more?.label).toBe("Show the other matches in Fix the sidebar scroll jump");
    expect(app.texts()).toContain("+3");
  });

  test("the excerpt names its author", async () => {
    const app = await openUnit("conversation-result-row");
    // The author and the excerpt are one line of text, as in React, so the author starts the run.
    expect(app.texts().filter((text) => text.startsWith("Agent:")).length).toBeGreaterThan(0);
    expect(app.texts().filter((text) => text.startsWith("You:")).length).toBeGreaterThan(0);
  });

  test("a row without an excerpt, age or context draws no excerpt line, age or meta line", async () => {
    const app = await openUnit("conversation-result-row");
    const id = "conversation-result-row-title-only";
    expect(app.count(`id:${id}-excerpt-action`)).toBe(0);
    expect(app.count(`id:${id}-age`)).toBe(0);
    expect(app.count(`id:${id}-meta`)).toBe(0);
  });

  test("more matches without a handler, or with none to show, draws no count", async () => {
    const app = await openUnit("conversation-result-row");
    expect(app.count("id:conversation-result-row-no-more-handler-more-matches")).toBe(0);
    expect(app.count("id:conversation-result-row-user-more-matches")).toBe(0);
  });

  test("context items keep their order, with a divider between items without icons", async () => {
    const app = await openUnit("conversation-result-row");
    const id = "conversation-result-row-context";
    const xs = ["project", "branch", "machine"].map((key) => app.layout(`id:${id}-meta-${key}`)?.x ?? -1);
    expect(xs[0] < xs[1] && xs[1] < xs[2]).toBe(true);
    expect(app.count(`id:${id}-meta-divider-0`)).toBe(0);
    expect(app.count(`id:${id}-meta-divider-1`)).toBe(1);
    expect(app.count(`id:${id}-meta-divider-2`)).toBe(1);
    expect(app.texts()).not.toContain("·");
  });
});
