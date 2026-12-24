import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { selectionCommentInputStates } from "../../src/ui/selection-comment-input.states";
import reactDark from "../../units/selection-comment-input/react.dark.layout.json";
import reactLight from "../../units/selection-comment-input/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...selectionCommentInputStates];

describe("SelectionCommentInput", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("selection-comment-input", { colorScheme: scheme });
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
    const app = await openUnit("selection-comment-input");
    const texts = [...app.texts(), ...states.map(({ id }) => app.value(`id:${id}-text-field-input`))];
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("attach calls onSubmit once", async () => {
    const app = await openUnit("selection-comment-input");
    await app.press("id:selection-comment-input-base-attach");
    expect(probeCount(app, "selection-comment-input-base:onSubmit")).toBe(1);
  });

  test("cancel calls onCancel once when there is text", async () => {
    const app = await openUnit("selection-comment-input");
    await app.press("id:selection-comment-input-base-cancel");
    expect(probeCount(app, "selection-comment-input-base:onCancel")).toBe(1);
  });

  test("cancel does nothing and hides while the field is empty", async () => {
    const app = await openUnit("selection-comment-input");
    expect(app.enabled("id:selection-comment-input-empty-cancel")).toBe(false);
    expect(app.accessibility("id:selection-comment-input-empty-cancel")).toBeNull();
  });

  test("controls are buttons with React's labels", async () => {
    const app = await openUnit("selection-comment-input");
    const attach = app.accessibility("id:selection-comment-input-base-attach");
    expect({ role: attach?.role, label: attach?.label }).toEqual({ role: "button", label: "Attach" });
    const cancel = app.accessibility("id:selection-comment-input-base-cancel");
    expect({ role: cancel?.role, label: cancel?.label }).toEqual({ role: "button", label: "Cancel" });
  });

  test("a comment that wraps past one line drops the attach button under the text", async () => {
    const app = await openUnit("selection-comment-input");
    const field = app.layout("id:selection-comment-input-long");
    const attach = app.layout("id:selection-comment-input-long-attach");
    const base = app.layout("id:selection-comment-input-base");
    expect((field?.height ?? 0) > (base?.height ?? 0)).toBe(true);
    expect((attach?.y ?? 0) - (field?.y ?? 0)).toBeGreaterThan(30);
    expect(attach?.x).toBe(app.layout("id:selection-comment-input-base-attach")?.x);
  });
});
