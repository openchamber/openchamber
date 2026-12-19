import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sessionRowChevronsStates } from "../../src/ui/session-row-chevrons.states";
import reactDark from "../../units/session-row-chevrons/react.dark.layout.json";
import reactLight from "../../units/session-row-chevrons/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...sessionRowChevronsStates];
const ids = [...states.map(({ id }) => id), ...states.flatMap(({ id }) => [`${id}-control`, `${id}-toggle`])];

describe("SessionRowChevrons", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-row-chevrons", { colorScheme: scheme });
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
    const app = await openUnit("session-row-chevrons");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the chevrons are buttons that say what they do and whether the row is expanded", async () => {
    const app = await openUnit("session-row-chevrons");
    const collapsed = app.accessibility("id:session-row-chevrons-base-control");
    expect(collapsed?.role).toBe("button");
    expect(collapsed?.name).toBe("Expand subsessions");
    expect(collapsed?.expanded).toBe(false);
    const expanded = app.accessibility("id:session-row-chevrons-tree-expanded-control");
    expect(expanded?.name).toBe("Collapse subsessions");
    expect(expanded?.expanded).toBe(true);
    expect(app.accessibility("id:session-row-chevrons-toggle-control")?.role).toBe("button");
  });

  test("a press toggles once", async () => {
    const app = await openUnit("session-row-chevrons");
    await app.press("id:session-row-chevrons-base-control");
    expect(probeCount(app, "session-row-chevrons-base:onToggle")).toBe(1);
    await app.press("id:session-row-chevrons-toggle-control");
    expect(probeCount(app, "session-row-chevrons-toggle:onToggle")).toBe(1);
  });

  test("the lead slot names its mark, and holds the chevron only when given one", async () => {
    const app = await openUnit("session-row-chevrons");
    expect(app.count("id:session-row-chevrons-slot-toggle")).toBe(0);
    expect(app.count("id:session-row-chevrons-slot-chevron-toggle")).toBe(1);
    expect(app.count("label:Lead")).toBeGreaterThan(0);
  });

  test("Enter on the focused chevron toggles once", async () => {
    const app = await openUnit("session-row-chevrons");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, "session-row-chevrons-base:onToggle")).toBe(1);
  });
});
