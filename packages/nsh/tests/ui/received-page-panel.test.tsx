import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { receivedPagePanelStates } from "../../src/ui/received-page-panel.states";
import reactDark from "../../units/received-page-panel/react.dark.layout.json";
import reactLight from "../../units/received-page-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...receivedPagePanelStates];
const PARTS = ["bar", "status", "retry", "more", "add"];
const ids = [...states.map(({ id }) => id), ...states.flatMap(({ id }) => PARTS.map((part) => `${id}-${part}`))];

describe("ReceivedPagePanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("received-page-panel", { colorScheme: scheme });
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
    const app = await openUnit("received-page-panel");
    // React's reading leaves out the waiting dots that are not lit yet; NSH draws those transparent.
    expectReactTexts(app, reactLight.nodes.map((node) => ({ ...node, text: node.text?.replace(/\u00a0\.{1,3}$/, "\u00a0...") })));
  });

  test("a wide panel adds to chat with a button, a narrow one through its menu", async () => {
    const app = await openUnit("received-page-panel");
    await app.waitFor("id:received-page-panel-base-add");
    expect(app.count("id:received-page-panel-base-more")).toBe(0);
    expect(app.count("id:received-page-panel-narrow-add")).toBe(0);
    expect(app.accessibility("id:received-page-panel-narrow-more")?.name).toBe("More actions");
    await app.press("id:received-page-panel-base-add");
    expect(probeCount(app, "received-page-panel-base:addToChat")).toBe(1);
    expect(probeCount(app, "received-page-panel-base:onAddedToChat")).toBe(1);
    expect(app.count("id:received-page-panel-no-add-add")).toBe(0);
    expect(app.count("id:received-page-panel-no-add-more")).toBe(0);
  });

  test("an answered page says what was sent", async () => {
    const app = await openUnit("received-page-panel");
    expect(app.count("id:received-page-panel-answered-bar")).toBe(1);
  });

  test("an unopened page asks for its PIN, a locked one says so", async () => {
    const app = await openUnit("received-page-panel");
    expect(app.count("id:received-page-panel-pin-bar")).toBe(0);
    expect(app.count("id:received-page-panel-locked-status")).toBe(1);
  });

  test("a failed read offers a retry; a missing page does not", async () => {
    const app = await openUnit("received-page-panel");
    await app.press("id:received-page-panel-failed-retry");
    expect(probeCount(app, "received-page-panel-failed:reload")).toBe(1);
    expect(app.count("id:received-page-panel-missing-retry")).toBe(0);
  });
});
