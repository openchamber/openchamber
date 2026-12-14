import { signal, View } from "nsh";

import type { ChatQuoteHighlightApi } from "@/components/chat/hooks/chatQuoteHighlightStore";
import type { InlineCommentDraft } from "@/stores/useInlineCommentDraftStore";
import { ComposerContextRows } from "../../src/ui/composer-context-rows";
import { ATTACHED_FILES, composerContextRowsStates, OPENABLE_SOURCES } from "../../src/ui/composer-context-rows.states";
import type { ComposerContextRowsState } from "../../src/ui/composer-context-rows.states";
import { probe } from "../probe";

function StateRows(props: { state: ComposerContextRowsState }) {
  const { id, target, isMobile, surfaceActive } = props.state;
  const drafts = signal<InlineCommentDraft[]>(props.state.drafts);
  const files = signal(ATTACHED_FILES);
  const quoteHighlights: ChatQuoteHighlightApi = {
    publishMarks: () => undefined,
    focusMark: (markId) => probe(`${id}:focusMark:${markId ?? "none"}`)(),
    reveal: (messageId) => probe(`${id}:reveal:${messageId}`)(),
  };
  return (
    <ComposerContextRows
      testID={id}
      draftTarget={target}
      isMobile={isMobile}
      surfaceActive={surfaceActive}
      onOpenAttachment={(filename) => probe(`${id}:openAttachment:${filename}`)()}
      drafts={drafts()}
      updateDraft={(_target, draftId, updates) => {
        probe(`${id}:updateDraft:${draftId}`)();
        drafts.set(drafts().map((entry) => (entry.id === draftId ? { ...entry, ...updates } : entry)));
        return true;
      }}
      removeDraft={(_target, draftId) => {
        probe(`${id}:removeDraft:${draftId}`)();
        drafts.set(drafts().filter((entry) => entry.id !== draftId));
      }}
      attachedFiles={files()}
      removeAttachedFile={(fileId) => {
        probe(`${id}:removeAttachedFile:${fileId}`)();
        files.set(files().filter((file) => file.id !== fileId));
      }}
      quoteHighlights={quoteHighlights}
      openCommentSource={{
        canOpen: (draft) => OPENABLE_SOURCES.includes(draft.source),
        open: (draft) => probe(`${id}:openSource:${draft.id}`)(),
      }}
    />
  );
}

export function ComposerContextRowsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {composerContextRowsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <StateRows state={state} />
        </View>
      ))}
    </View>
  );
}
