import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sessionRowActionsStates } from "../../src/ui/session-row-actions.states";
import reactDark from "../../units/session-row-actions/react.dark.layout.json";
import reactLight from "../../units/session-row-actions/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = sessionRowActionsStates.flatMap(({ id }) => [`${id}-row`, id, `${id}-work`, `${id}-menu-button`]);
const HOVER = "session-row-actions-hover";
const ALWAYS = "session-row-actions-always";

describe("SessionRowActions", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-row-actions", { colorScheme: scheme });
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
    const app = await openUnit("session-row-actions");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("hover actions stay hidden until the row is hovered; always-shown actions show", async () => {
    const app = await openUnit("session-row-actions");
    expect(app.viewStyle(`id:${HOVER}`)?.opacity).toBe(0);
    expect(app.viewStyle(`id:${ALWAYS}`)?.opacity).toBe(1);
    await app.hover(`id:${HOVER}-row`);
    expect(app.viewStyle(`id:${HOVER}`)?.effectiveOpacity).toBe(1);
  });

  test("keyboard: Tab into a hover-only row reveals its actions and Enter runs the focused one", async () => {
    const app = await openUnit("session-row-actions", {}, { state: HOVER });
    expect(app.viewStyle(`id:${HOVER}`)?.opacity).toBe(0);
    await app.keyboard.press("tab");
    await app.waitUntil(() => app.viewStyle(`id:${HOVER}`)?.effectiveOpacity === 1);
    await app.keyboard.press("enter");
    await app.waitUntil(() => probeCount(app, `${HOVER}:work`) === 1);
  });

  test("the work toggle names its action and calls it once", async () => {
    const app = await openUnit("session-row-actions");
    expect(app.accessibility(`id:${HOVER}-work`)?.label).toBe("Track as in work");
    expect(app.accessibility("id:session-row-actions-in-work-open-work")?.label).toBe("Mark done");
    await app.hover(`id:${HOVER}-row`);
    await app.press(`id:${HOVER}-work`);
    expect(probeCount(app, `${HOVER}:work`)).toBe(1);
  });

  test("the menu button shows where actions always show, and an open menu shows its content", async () => {
    const app = await openUnit("session-row-actions");
    expect(app.accessibility(`id:${ALWAYS}-menu-button`)?.label).toBe("Session menu");
    expect(app.count("id:session-row-actions-in-work-open-menu-rename")).toBe(1);
    expect(app.count(`id:${ALWAYS}-work`)).toBe(0);
  });
});
