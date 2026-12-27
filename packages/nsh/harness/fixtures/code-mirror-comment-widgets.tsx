import { View } from "nsh";

import { buildCodeMirrorCommentWidgets } from "../../src/ui/code-mirror-comment-widgets";
import { codeMirrorCommentWidgetsStates } from "../../src/ui/code-mirror-comment-widgets.states";
import { probe } from "../probe";

export function CodeMirrorCommentWidgetsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {codeMirrorCommentWidgetsStates.map((state) => {
        const widgets = buildCodeMirrorCommentWidgets({
          drafts: state.drafts,
          editingDraftId: state.editingDraftId,
          commentText: "Draft text",
          onTextChange: () => undefined,
          selection: state.selection,
          isDragging: state.isDragging,
          fileLabel: "session.ts",
          newWidgetId: "new",
          mapDraftToRange: (entry) => ({ start: entry.startLine, end: entry.endLine }),
          onSave: () => {
            probe(`${state.id}:save`)();
            return true;
          },
          onCancel: probe(`${state.id}:cancel`),
          onEdit: (entry) => probe(`${state.id}:edit:${entry.id}`)(),
          onDelete: (entry) => probe(`${state.id}:delete:${entry.id}`)(),
        });
        return (
          <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
            <View testID={state.id} class="gap-2">
              {widgets.map((widget) => (
                <View testID={`${state.id}-${widget.id}`} accessibilityLabel={String(widget.afterLine)}>{widget.content(() => undefined, () => widget.lineRange)}</View>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}
