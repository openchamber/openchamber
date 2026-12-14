import { buildCodeMirrorCommentWidgets } from "@/components/comments/CodeMirrorCommentWidgets";
import { I18nProvider } from "@/lib/i18n";

import { codeMirrorCommentWidgetsStates } from "../../../src/ui/code-mirror-comment-widgets.states";

const noop = () => undefined;
const saved = () => true;

export function CodeMirrorCommentWidgetsFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {codeMirrorCommentWidgetsStates.map((state) => {
          const widgets = buildCodeMirrorCommentWidgets({
            drafts: state.drafts,
            editingDraftId: state.editingDraftId,
            commentText: "Draft text",
            onTextChange: noop,
            selection: state.selection,
            isDragging: state.isDragging,
            fileLabel: "session.ts",
            newWidgetId: "new",
            mapDraftToRange: (entry) => ({ start: entry.startLine, end: entry.endLine }),
            onSave: saved,
            onCancel: noop,
            onEdit: noop,
            onDelete: noop,
          });
          return (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <div data-testid={state.id} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {widgets.map((widget) => (
                  <div key={widget.id} data-testid={`${state.id}-${widget.id}`} aria-label={String(widget.afterLine)}>{widget.content}</div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </I18nProvider>
  );
}
