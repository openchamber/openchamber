import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { reviewScopeDrillPaneStates } from "../../src/ui/review-scope-drill-pane.states";
import reactDark from "../../units/review-scope-drill-pane/react.dark.layout.json";
import reactLight from "../../units/review-scope-drill-pane/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...reviewScopeDrillPaneStates];
const PARTS = ["list", "header", "error", "prompt", "tree", "file", "accordion"];
const shown = (app: { count: (selector: string) => number }, id: string) => app.count(`id:${id}`);

describe("ReviewScopeDrillPane", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("review-scope-drill-pane", { colorScheme: scheme });
      for (const id of states.flatMap((state) => [state.id, ...PARTS.map((name) => `${state.id}-${name}`)])) {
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

  test("wide: the list and the prompt until drilled, then the header, the tree and the file", async () => {
    const app = await openUnit("review-scope-drill-pane");
    expect([shown(app, "review-scope-drill-pane-wide-list-list"), shown(app, "review-scope-drill-pane-wide-list-prompt")]).toEqual([1, 1]);
    expect([shown(app, "review-scope-drill-pane-wide-drilled-tree"), shown(app, "review-scope-drill-pane-wide-drilled-file")]).toEqual([1, 1]);
    expect([shown(app, "review-scope-drill-pane-wide-error-tree"), shown(app, "review-scope-drill-pane-wide-error-error")]).toEqual([0, 1]);
  });

  test("narrow: the list until drilled, then the header and the accordion or the error", async () => {
    const app = await openUnit("review-scope-drill-pane");
    expect(shown(app, "review-scope-drill-pane-narrow-list-list")).toBe(1);
    expect([shown(app, "review-scope-drill-pane-narrow-drilled-list"), shown(app, "review-scope-drill-pane-narrow-drilled-accordion")]).toEqual([0, 1]);
    expect([shown(app, "review-scope-drill-pane-narrow-error-accordion"), shown(app, "review-scope-drill-pane-narrow-error-error")]).toEqual([0, 1]);
  });

  test("wide and not drilled: the list stays in the column while a chosen scope fills the detail", async () => {
    const app = await openUnit("review-scope-drill-pane");
    const id = "review-scope-drill-pane-wide-header-not-drilled";
    expect([shown(app, `${id}-list`), shown(app, `${id}-file`), shown(app, `${id}-tree`), shown(app, `${id}-prompt`)]).toEqual([1, 1, 0, 0]);
    const error = "review-scope-drill-pane-wide-error-not-drilled";
    expect([shown(app, `${error}-list`), shown(app, `${error}-error`), shown(app, `${error}-file`)]).toEqual([1, 1, 0]);
  });

  test("drilled without a header is the list, wide with the prompt beside it", async () => {
    const app = await openUnit("review-scope-drill-pane");
    const wide = "review-scope-drill-pane-wide-drilled-no-header";
    expect([shown(app, `${wide}-list`), shown(app, `${wide}-prompt`), shown(app, `${wide}-tree`)]).toEqual([1, 1, 0]);
    const narrow = "review-scope-drill-pane-narrow-drilled-no-header";
    expect([shown(app, `${narrow}-list`), shown(app, `${narrow}-accordion`)]).toEqual([1, 0]);
  });
});
