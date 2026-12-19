import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { buildCodeMirrorCommentWidgets } from "../../src/ui/code-mirror-comment-widgets";
import { codeMirrorCommentWidgetsStates } from "../../src/ui/code-mirror-comment-widgets.states";
import reactDark from "../../units/code-mirror-comment-widgets/react.dark.layout.json";
import reactLight from "../../units/code-mirror-comment-widgets/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...codeMirrorCommentWidgetsStates];
const options = (index: number) => {
  const state = states[index];
  return {
    drafts: state.drafts,
    editingDraftId: state.editingDraftId,
    commentText: "",
    onTextChange: () => undefined,
    selection: state.selection,
    isDragging: state.isDragging,
    fileLabel: "session.ts",
    newWidgetId: "new",
    mapDraftToRange: (entry: (typeof state.drafts)[number]) => ({ start: entry.startLine, end: entry.endLine }),
    onSave: () => true,
    onCancel: () => undefined,
    onEdit: () => undefined,
    onDelete: () => undefined,
  };
};

describe("buildCodeMirrorCommentWidgets", () => {
  test("a card after the last line of each draft", () => {
    const widgets = buildCodeMirrorCommentWidgets(options(0));
    expect(widgets.map((widget) => [widget.id, widget.afterLine])).toEqual([["card-first", 5], ["card-second", 12]]);
  });

  test("the edited draft becomes an input, and a selection gets no new input while a draft is edited", () => {
    const widgets = buildCodeMirrorCommentWidgets(options(1));
    expect(widgets.map((widget) => widget.id)).toEqual(["card-first", "edit-second"]);
  });

  test("a new input goes after the selection's last line, whichever way it was dragged", () => {
    const widgets = buildCodeMirrorCommentWidgets(options(2));
    expect(widgets.map((widget) => [widget.id, widget.afterLine])).toEqual([["new", 9]]);
  });

  test("no new input while the selection is still being dragged", () => {
    expect(buildCodeMirrorCommentWidgets(options(3))).toEqual([]);
  });

  test("every widget has a height for the editor's block layout", () => {
    for (const widget of buildCodeMirrorCommentWidgets(options(1))) expect(widget.height).toBeGreaterThan(0);
  });

  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("code-mirror-comment-widgets", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect({ id, inReference: expected !== undefined }).toEqual({ id, inReference: true });
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }
});
