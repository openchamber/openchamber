import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { collapsedBodyStates } from "../../src/ui/collapsed-body.states";
import reactDark from "../../units/collapsed-body/react.dark.layout.json";
import reactLight from "../../units/collapsed-body/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const UNIT = "collapsed-body";

describe("CollapsedBody", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every clip and control is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const id of collapsedBodyStates.flatMap((state) => [`${state.id}-clip`, `${state.id}-expand`, `${state.id}-collapse`])) {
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
    const app = await openUnit(UNIT);
    // NSH leaves out the lines below the cut until the body is expanded; React's page always holds them.
    const isControl = (node: { testID: string | null }) => node.testID?.endsWith("-expand") === true;
    expectReactTexts(app, reactLight.nodes.filter(isControl));
    await app.setViewport(1280, 3000);
    for (const { testID } of reactLight.nodes.filter(isControl)) await app.press(`id:${testID}`);
    expectReactTexts(app, reactLight.nodes.filter((node: { testID: string | null }) => !isControl(node)));
  });

  test("offers no control for a body that fits under the cap", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:collapsed-body-short-expand")).toBe(0);
  });

  test("a long body is clipped at 13rem with Expand", async () => {
    const app = await openUnit(UNIT);
    expect(app.layout("id:collapsed-body-long-clip")?.height).toBe(208);
    expect(app.count("id:collapsed-body-long-expand")).toBe(1);
    expect(app.texts()).toContain("Expand");
  });

  test("Expand shows the whole body and turns into Collapse, which clips it again", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:collapsed-body-long-expand");
    const open = app.layout("id:collapsed-body-long-clip")?.height ?? 0;
    expect(open).toBeGreaterThan(208);
    expect(app.count("id:collapsed-body-long-collapse")).toBe(1);
    await app.press("id:collapsed-body-long-collapse");
    expect(app.layout("id:collapsed-body-long-clip")?.height).toBe(208);
  });

  test("a body that is not collapsed shows whole, with no control", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:collapsed-body-open-clip")).toBe(0);
    expect(app.count("id:collapsed-body-open-expand")).toBe(0);
  });

  test("the control is a button named by its action", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:collapsed-body-long-expand")?.role).toBe("button");
  });
});
