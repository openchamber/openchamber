import { View } from "nsh";

import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";

import { ReviewAvatar, ReviewDraftCard, ReviewThreadCard } from "../../src/ui/review-cards";
import {
  cardTestID,
  reviewAvatarStates,
  reviewDraftCardStates,
  reviewThreadCardStates,
  type ReviewFlags,
} from "../../src/ui/review-cards.states";
import { probe } from "../probe";

const never = new Promise<boolean>(() => {});

function fixtureReview(id: string, flags: ReviewFlags): ChangeRequestReview {
  const answer = (name: string) => {
    probe(`${id}:${name}`)();
    return flags.hang ? never : Promise.resolve(true);
  };
  return {
    state: null,
    readFailed: false,
    fileComments: true,
    canWrite: flags.canWrite,
    addComment: () => answer("add"),
    updateComment: () => answer("update"),
    deleteComment: () => answer("delete"),
    reply: flags.reply ? () => answer("reply") : undefined,
    setResolved: flags.resolve ? (_thread, resolved) => answer(resolved ? "resolve" : "unresolve") : undefined,
    attachThread: () => probe(`${id}:attach`)(),
    submit: () => answer("submit"),
    discard: () => answer("discard"),
  };
}

export function ReviewCardsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {reviewAvatarStates.map(({ id, width, direction, person }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={id} class="flex-row items-center">
            <ReviewAvatar testID={cardTestID(id)} person={person} />
          </View>
        </View>
      ))}
      {reviewDraftCardStates.map(({ id, width, direction, comment, fileLabel, maxWidth, review }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={id}>
            <ReviewDraftCard
              testID={cardTestID(id)}
              comment={comment}
              review={fixtureReview(id, review)}
              excerpt={null}
              fileLabel={fileLabel}
              maxWidth={maxWidth}
            />
          </View>
        </View>
      ))}
      {reviewThreadCardStates.map(({ id, width, direction, thread, maxWidth, review }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={id}>
            <ReviewThreadCard testID={cardTestID(id)} thread={thread} review={fixtureReview(id, review)} excerpt={null} maxWidth={maxWidth} />
          </View>
        </View>
      ))}
    </View>
  );
}
