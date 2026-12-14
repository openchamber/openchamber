import { View } from "nsh";

import { SourceBoardReply, SourceBoardTrackerReply, type SourceBoardSourceControl } from "../../src/ui/source-board-reply";
import {
  sourceBoardContext,
  sourceBoardDescriptors,
  sourceBoardReplyStates,
  sourceBoardTrackerDescriptor,
  sourceBoardTrackerItem,
  sourceBoardTrackerReplyStates,
} from "../../src/ui/source-board-reply.states";
import { probe } from "../probe";

const pending = () => new Promise<never>(() => undefined);

const api = (id: string): SourceBoardSourceControl => ({
  changeRequestComment: (input) => {
    probe(`comment:${id}:pull:${input.target.number}:${input.body}:${input.idempotencyKey}`)();
    return pending();
  },
  discussionComment: (input) => {
    probe(`comment:${id}:discussion:${input.target.number}:${input.body}:${input.idempotencyKey}`)();
    return pending();
  },
  issueComment: (input) => {
    probe(`comment:${id}:issue:${input.target.number}:${input.body}:${input.idempotencyKey}`)();
    return pending();
  },
  changeRequestStartThread: (input) => {
    probe(`thread:${id}:${input.target.number}:${input.body}`)();
    return pending();
  },
  changeRequestReview: (input) => {
    probe(`review:${id}:${input.verdict ?? "votes"}:${input.target.number}:${input.target.headSha}:${input.body ?? ""}`)();
    return pending();
  },
});

export function SourceBoardReplyFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sourceBoardReplyStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <SourceBoardReply
            testID={state.id}
            reference={state.reference}
            context={sourceBoardContext(state.reference.provider)}
            onRefresh={probe(`refresh:${state.id}`)}
            voteLabels={state.voteLabels}
            onLatestRevision={state.onLatestRevision}
            sourceControl={api(state.id)}
            descriptor={sourceBoardDescriptors.find((descriptor) => descriptor.id === state.reference.provider)}
            newMutationKey={() => `key-${state.id}`}
          />
        </View>
      ))}
      {sourceBoardTrackerReplyStates.map((state) => (
        <View testID={state.id} style={{ width: state.width }}>
          <SourceBoardTrackerReply
            item={sourceBoardTrackerItem}
            descriptor={sourceBoardTrackerDescriptor(state.comments)}
            onRefresh={probe(`refresh:${state.id}`)}
          />
        </View>
      ))}
    </View>
  );
}
