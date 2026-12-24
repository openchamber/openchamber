import { View } from "nsh";
import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";

import { ReviewSubmitButton, ReviewSubmitForm } from "../../src/ui/review-submit-button";
import { reviewSubmitDescriptors, reviewSubmitStates } from "../../src/ui/review-submit-button.states";
import type { ReviewSubmitState } from "../../src/ui/review-submit-button.states";
import { probe } from "../probe";

export const REVIEW_PENDING_STATE = "review-form-one";

const done = () => Promise.resolve(true);

const reviewOf = ({ id, review }: ReviewSubmitState): ChangeRequestReview => ({
  ...review,
  fileComments: true,
  addComment: done,
  updateComment: done,
  deleteComment: done,
  attachThread: () => undefined,
  submit: (submission) => {
    probe(`${id}:submit:${"verdict" in submission ? submission.verdict : "votes"}:${submission.body ?? ""}`)();
    return id === REVIEW_PENDING_STATE ? new Promise<boolean>(() => undefined) : Promise.resolve(true);
  },
  discard: () => {
    probe(`${id}:discard`)();
    return Promise.resolve(true);
  },
});

const seedProviders = () => {
  useSourceControlProviderRegistry.setState({ ordered: reviewSubmitDescriptors, byId: new Map(reviewSubmitDescriptors.map((descriptor) => [descriptor.id, descriptor])) });
};

export function ReviewSubmitFormFixture() {
  seedProviders();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {reviewSubmitStates.map((state) => (
        <View testID={`${state.id}-frame`} class="items-start" style={{ width: state.width, direction: state.direction }}>
          {state.kind === "form" ? (
            <View class="w-full">
              <ReviewSubmitForm
                testID={state.id}
                review={reviewOf(state)}
                provider={state.provider}
                voteLabels={state.voteLabels}
                onDone={probe(`${state.id}:done`)}
              />
            </View>
          ) : (
            <ReviewSubmitButton
              testID={state.id}
              review={reviewOf(state)}
              provider={state.provider}
            />
          )}
        </View>
      ))}
    </View>
  );
}
