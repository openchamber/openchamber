import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { knowledgeCardStates } from "../../src/ui/knowledge-card.states";
import reactDark from "../../units/knowledge-card/react.dark.layout.json";
import reactLight from "../../units/knowledge-card/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...knowledgeCardStates];

describe("KnowledgeCard", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("knowledge-card", { colorScheme: scheme });
      for (const { id } of states) {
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
    const app = await openUnit("knowledge-card");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the card is a button named by its label, selected when it is the open entry", async () => {
    const app = await openUnit("knowledge-card");
    const card = app.accessibility("id:knowledge-card-base");
    expect(card?.role).toBe("button");
    expect(card?.label).toBe("Open note: Release checklist");
    expect(card?.selected).toBe(false);
    expect(app.accessibility("id:knowledge-card-selected")?.selected).toBe(true);
  });

  test("a press on the card opens it once", async () => {
    const app = await openUnit("knowledge-card");
    await app.press("id:knowledge-card-base >> text:Tag, build, upload, then announce.");
    expect(probeCount(app, "knowledge-card-base:onOpen")).toBe(1);
  });

  test("a press on an action runs the action and does not open the card", async () => {
    const app = await openUnit("knowledge-card");
    await app.press("id:knowledge-card-base-actions >> label:Cancel");
    expect(probeCount(app, "knowledge-card-base:action")).toBe(1);
    expect(probeCount(app, "knowledge-card-base:onOpen")).toBe(0);
  });

  test("a card with menu items opens its context menu on a right click", async () => {
    const app = await openUnit("knowledge-card");
    await app.rightClick("id:knowledge-card-base");
    await app.chooseMenuItem("Cancel");
    expect(probeCount(app, "knowledge-card-base:menu:delete")).toBe(1);
    expect(probeCount(app, "knowledge-card-base:onOpen")).toBe(0);
  });
});
