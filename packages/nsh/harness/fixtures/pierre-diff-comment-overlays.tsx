import { host, signal, View } from "nsh";

import { PierreDiffCommentOverlays } from "../../src/ui/pierre-diff-comment-overlays";
import { EXCERPT, FILE, SELECTED_STYLE, overlayFixture, overlayID, pierreDiffCommentOverlaysStates } from "../../src/ui/pierre-diff-comment-overlays.states";
import { probe } from "../probe";

function OverlayFrame({ state }: { state: typeof pierreDiffCommentOverlaysStates[number] }) {
  const name = overlayID(state.id);
  const { drafts, reviewItems, review, selection, ids } = overlayFixture(state);
  const saved = signal(drafts);
  const editing = signal(state.editingDraftId ?? null);
  const selected = signal(selection);
  const text = signal(state.commentText ?? "");
  const close = () => { selected.set(null); editing.set(null); };
  return (
    <View testID={`${name}-frame`} style={{ width: state.width, direction: state.direction ?? "ltr" }}>
      <View testID={name}>
        {ids.map((id) => (
          <View testID={`${name}-slot-${id}`} style={{ marginLeft: state.inset }}>
            <PierreDiffCommentOverlays
              testID={name}
              annotationTarget={{ id, width: state.targetWidth ?? state.width, remainingWidth: state.width - (state.inset ?? 0) }}
              fallbackMaxWidth={state.width}
              selectedLineColor={state.tone ? SELECTED_STYLE : undefined}
              drafts={saved()}
              selection={selected()}
              editingDraftId={editing()}
              commentText={text()}
              onTextChange={(value) => { text.set(value); probe(`${name}:text:${value}`)(); }}
              fileLabel={FILE}
              onSave={(value, range) => {
                probe(`${name}:save:${value}:${JSON.stringify(range)}`)();
                if (state.refused) return false;
                close();
                return true;
              }}
              onCancel={() => { close(); probe(`${name}:cancel`)(); }}
              onEdit={(draft) => { text.set(draft.text); editing.set(draft.id); probe(`${name}:edit:${draft.id}`)(); }}
              onDelete={(draft) => { saved.set(saved().filter((item) => item.id !== draft.id)); probe(`${name}:delete:${draft.id}`)(); }}
              review={review}
              reviewItems={reviewItems}
              reviewField={review ? { add: async (value, range) => {
                probe(`${name}:review:${value}:${JSON.stringify(range)}`)();
                close();
                return true;
              } } : undefined}
              excerptOf={() => EXCERPT}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

export function PierreDiffCommentOverlaysFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {pierreDiffCommentOverlaysStates.filter(({ id }) => !host.params.only || host.params.only === id).map((state) => <OverlayFrame state={state} />)}
    </View>
  );
}
