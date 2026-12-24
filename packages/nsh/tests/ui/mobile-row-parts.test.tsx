import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { mobileRowPartsStates } from "../../src/ui/mobile-row-parts.states";
import reactDark from "../../units/mobile-row-parts/react.dark.layout.json";
import reactLight from "../../units/mobile-row-parts/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const UNIT = "mobile-row-parts";
const states = [...mobileRowPartsStates];

describe("mobileRowParts", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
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
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a chevron names what it expands, says whether it is expanded, and toggles once", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:mobile-chevron-session")?.expanded).toBe(false);
    expect(app.accessibility("id:mobile-chevron-session-open")?.expanded).toBe(true);
    expect(app.accessibility("id:mobile-chevron-work")?.name).toContain("openchamber");
    await app.press("id:mobile-chevron-session");
    expect(probeCount(app, "mobile-chevron-session:toggle")).toBe(1);
  });

  test("a two-line row selects on press, and a plain one has no button", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:mobile-two-line-select")?.name).toBe("Port the composer");
    await app.press("id:mobile-two-line-select");
    expect(probeCount(app, "mobile-two-line:select")).toBe(1);
    expect(app.count("id:mobile-two-line-plain-select")).toBe(0);
  });

  test("swipe actions are named, an armed delete fills, a disabled one takes no press", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:mobile-swipe-destructive")?.name).toBe("Delete");
    expect(app.viewStyle("id:mobile-swipe-armed")?.backgroundColor ?? null).not.toBeNull();
    expect(app.viewStyle("id:mobile-swipe-destructive")?.backgroundColor ?? null).toBeNull();
    await pressDisabled(app, "id:mobile-swipe-disabled");
    expect(probeCount(app, "mobile-swipe-disabled:click")).toBe(0);
    await app.press("id:mobile-swipe-success");
    expect(probeCount(app, "mobile-swipe-success:click")).toBe(1);
  });

  test("show more and show fewer call with their kind", async () => {
    const app = await openUnit(UNIT);
    expect(app.texts()).toContain("Show more");
    await app.press("id:mobile-show-both-more");
    await app.press("id:mobile-show-both-fewer");
    expect(probeCount(app, "mobile-show-both:more")).toBe(1);
    expect(probeCount(app, "mobile-show-both:fewer")).toBe(1);
    expect(app.count("id:mobile-show-more-fewer")).toBe(0);
  });
});
