import { host, platform, Text, View } from "nsh";

import { ReferenceReviews } from "../../src/ui/reference-reviews";
import { authStatusOf, contextOf, descriptorOf, dismissReceipt, referenceOf, referenceReviewsStates } from "../../src/ui/reference-reviews.states";
import { probe } from "../probe";

export function ReferenceReviewsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const failWrite = host.params.failWrite === "true";
  return (
    <View testID="fixture" class="self-start items-start gap-4 bg-background p-4 text-foreground">
      {referenceReviewsStates.map((state) => (
        <View testID={`${state.id}-frame`} class="gap-1" style={{ width: state.width, direction: state.direction }}>
          <ReferenceReviews
            testID={state.id}
            pull={state.pull}
            reference={referenceOf(state)}
            reviewersControl={state.reviewersControl ? <Text testID={`${state.id}-control`}>+</Text> : undefined}
            actions={state.actions ? { context: contextOf(state), onChanged: probe(`${state.id}:onChanged`) } : undefined}
            sourceControlProvider={descriptorOf(state)}
            sourceControlAuthEntry={{ status: authStatusOf(state), isLoading: false, hasChecked: true }}
            newMutationKey={() => "mutation-key"}
            changeRequestDismissReview={(payload) => {
              probe(`${state.id}:dismissReview:${payload.reviewId ?? ""}:${payload.message ?? ""}:${payload.dismissed === false ? "restore" : ""}`)();
              return failWrite ? Promise.reject(new Error("forbidden")) : Promise.resolve(dismissReceipt);
            }}
          />
        </View>
      ))}
    </View>
  );
}
