import { signal, View } from "nsh";

import { Button } from "../../src/ui/button";

import { ReferenceCommentsSection } from "../../src/ui/reference-comments-section";
import { REFERENCE_COMMENTS_NOW, referenceCommentsSectionStates } from "../../src/ui/reference-comments-section.states";
import type { ReferenceCommentsSectionState } from "../../src/ui/reference-comments-section.states";
import { probe } from "../probe";

function SectionFrame(props: { state: ReferenceCommentsSectionState }) {
  const { id, width, direction, state, total, activity, attachments, newestFirst, toggleThreads } = props.state;
  const lost = signal(props.state.threadsUnavailable === true);
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      {toggleThreads ? <Button testID={`${id}-toggle-threads`} size="xs" variant="outline" label="Lose the thread read" onPress={() => lost.set(true)} /> : null}
      <ReferenceCommentsSection
        testID={id}
        state={state}
        total={total}
        activity={activity}
        now={REFERENCE_COMMENTS_NOW}
        newestFirst={newestFirst}
        threadsUnavailable={lost()}
        attachments={attachments ? {
          onAttach: (comment) => probe(`${id}:attach:${comment.key}`)(),
          onAttachAll: (comments) => probe(`${id}:attachAll:${comments.map((comment) => comment.key).join(",")}`)(),
        } : undefined}
      />
    </View>
  );
}

export function ReferenceCommentsSectionFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {referenceCommentsSectionStates.map((state) => (
        <SectionFrame state={state} />
      ))}
    </View>
  );
}
