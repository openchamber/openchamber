import { View } from "nsh";

import { ReferenceComments } from "../../src/ui/reference-comments";
import { REFERENCE_NOW, referenceCommentsStates } from "../../src/ui/reference-comments.states";
import { probe } from "../probe";

export function ReferenceCommentsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {referenceCommentsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <ReferenceComments
            testID={state.id}
            entries={state.entries}
            now={REFERENCE_NOW}
            openLink={(url) => probe(`${state.id}:open:${url}`)()}
            onAttachComment={state.actions ? (comment) => probe(`${state.id}:attach:${comment.key}`)() : undefined}
            threadActions={state.actions ? {
              reply: async (threadId, body) => {
                probe(`${state.id}:reply:${threadId}:${body}`)();
                return true;
              },
              setResolved: async (threadId, resolved) => {
                probe(`${state.id}:resolve:${threadId}:${resolved}`)();
                return true;
              },
              setAnswer: async (threadId, answer) => {
                probe(`${state.id}:answer:${threadId}:${answer}`)();
                return true;
              },
            } : undefined}
            commentActions={state.actions ? {
              draftScope: state.id,
              update: async (comment, body) => probe(`${state.id}:update:${comment.key}:${body}`)(),
              remove: async (comment) => probe(`${state.id}:remove:${comment.key}`)(),
            } : undefined}
          />
        </View>
      ))}
    </View>
  );
}
