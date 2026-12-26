import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { statusRowStates } from "../../src/ui/status-row.states";
import reactDark from "../../units/status-row/react.dark.layout.json";
import reactLight from "../../units/status-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const ids = statusRowStates.flatMap((state) => [state.id, `${state.id}-pill`, `${state.id}-background`, `${state.id}-placeholder`]);

describe("StatusRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every row is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("status-row", { colorScheme: scheme });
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
    const app = await openUnit("status-row");
    // The countdown ran for three seconds before React was read.
    expectReactTexts(app, reactLight.nodes.map((node: { testID: string | null; text: string | null }) => ({ ...node, text: node.text?.replace("in 27s", "in 30s") })));
  });

  test("nothing is drawn while idle", async () => {
    const app = await openUnit("status-row");
    expect(app.count("id:status-row-idle")).toBe(0);
  });

  test("while aborting the row keeps its pill but drops the working text", async () => {
    const app = await openUnit("status-row");
    expect(app.count("id:status-row-aborting-pill")).toBe(1);
    expect(app.count("id:status-row-aborting-placeholder")).toBe(0);
    expect(app.count("id:status-row-working-placeholder")).toBe(1);
  });

  test("the background button sends the work to the background once", async () => {
    const app = await openUnit("status-row");
    expect(app.count("id:status-row-working-background")).toBe(0);
    await app.press("id:status-row-generic-background");
    expect(probeCount(app, "status-row-generic:background")).toBe(1);
  });

  test("the background control is a named button that Return presses once", async () => {
    const app = await openUnit("status-row");
    const button = app.accessibility("id:status-row-generic-background");
    expect(button?.role).toBe("button");
    expect(button?.name).toBe(t("chat.statusRow.background.action"));
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, "status-row-generic:background")).toBe(1);
  });

  test("every working state but aborting and a generic status draws the working text", async () => {
    const app = await openUnit("status-row");
    for (const state of statusRowStates) {
      const expected = state.isWorking && !state.abortActive && !state.isGenericStatus ? 1 : 0;
      expect({ id: state.id, placeholder: app.count(`id:${state.id}-placeholder`) }).toEqual({ id: state.id, placeholder: expected });
    }
  });
});
