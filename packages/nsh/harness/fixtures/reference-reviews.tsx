import { cleanup, host, platform, signal, Text, View } from "nsh";

import { ReferencePreview } from "../../src/ui/reference-preview";
import { ReferenceReviews } from "../../src/ui/reference-reviews";
import { authStatusOf, contextOf, descriptorOf, dismissReceipt, referenceOf, referenceReviewsStates } from "../../src/ui/reference-reviews.states";
import { probe } from "../probe";

const dismissReview = (id: string, failWrite: boolean) => (payload: { reviewId?: string; message?: string; dismissed?: boolean }) => {
  probe(`${id}:dismissReview:${payload.reviewId ?? ""}:${payload.message ?? ""}:${payload.dismissed === false ? "restore" : ""}`)();
  return failWrite ? Promise.reject(new Error("forbidden")) : Promise.resolve(dismissReceipt);
};

function ReviewsInPreview(props: { state: (typeof referenceReviewsStates)[number] }) {
  const state = props.state;
  const pass = signal(0);
  const timer = setInterval(() => {
    pass.set(pass() + 1);
    probe("preview:pass")();
  }, 100);
  cleanup(() => clearInterval(timer));
  const detail = { number: 1234, comments: [], commentTotal: 0, pull: state.pull };
  const board = () => {
    pass();
    return {
      item: { source: "repository" as const, reference: referenceOf(state) },
      detail: { status: "ready" as const, value: { ...detail } },
      threadActions: { reviews: { context: contextOf(state), onChanged: probe(`${state.id}:onChanged`) } },
      reviewWrites: {
        sourceControlProvider: descriptorOf(state),
        sourceControlAuthEntry: { status: authStatusOf(state), isLoading: false, hasChecked: true },
        newMutationKey: () => "mutation-key",
        changeRequestDismissReview: dismissReview(state.id, false),
      },
    };
  };
  return (
    <View testID="fixture" class="h-[640px] w-[560px] bg-background text-foreground">
      <ReferencePreview
        testID="preview"
        item={board().item}
        directory={null}
        pinned
        purpose="attach"
        now={1775045100000}
        pullStatus={{ status: "idle" }}
        trackerDetail={{ status: "idle" }}
        repositoryDetail={board().detail}
        includeDiff={false}
        onIncludeDiffChange={() => undefined}
        threadActions={board().threadActions}
        reviewWrites={board().reviewWrites}
        sourceControlProvider={() => descriptorOf(state)}
      />
    </View>
  );
}

export function ReferenceReviewsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const failWrite = host.params.failWrite === "true";
  const previewed = referenceReviewsStates.find(({ id }) => id === host.params.preview);
  if (previewed) return <ReviewsInPreview state={previewed} />;
  return (
    <View testID="fixture" class="self-start items-start gap-4 bg-background p-4 text-foreground">
      {referenceReviewsStates.map((state) => (
        <View testID={`${state.id}-frame`} class="grid gap-x-3 gap-y-1" style={{ width: state.width, direction: state.direction, gridTemplateColumns: "max-content minmax(0, 1fr)" }}>
          <ReferenceReviews
            testID={state.id}
            pull={state.pull}
            reference={referenceOf(state)}
            reviewersControl={state.reviewersControl ? <Text testID={`${state.id}-control`}>+</Text> : undefined}
            actions={state.actions ? { context: contextOf(state), onChanged: probe(`${state.id}:onChanged`) } : undefined}
            sourceControlProvider={descriptorOf(state)}
            sourceControlAuthEntry={{ status: authStatusOf(state), isLoading: false, hasChecked: true }}
            newMutationKey={() => "mutation-key"}
            changeRequestDismissReview={dismissReview(state.id, failWrite)}
          />
        </View>
      ))}
    </View>
  );
}
