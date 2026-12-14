import { host, platform, View } from "nsh";

import { MobileCleanState, MobileDiffDetail } from "../../src/ui/mobile-diff-detail";
import { mobileDiffDetailStates } from "../../src/ui/mobile-diff-detail.states";
import { probe } from "../probe";

export function MobileChangesStateFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {mobileDiffDetailStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
          {state.kind === "clean" ? (
            <MobileCleanState testID={state.id} />
          ) : (
            <MobileDiffDetail
              testID={state.id}
              path={state.path}
              previousPath={state.previousPath}
              subtitle={state.subtitle}
              diff={state.diff}
              fileExists={state.fileExists}
              unavailableReason={state.unavailableReason}
              error={state.error}
              onBack={probe(`${state.id}:back`)}
              onRetry={probe(`${state.id}:retry`)}
              isReviewed={state.isReviewed}
              onToggleReviewed={state.reviewable ? probe(`${state.id}:toggleReviewed`) : undefined}
            />
          )}
        </View>
      ))}
    </View>
  );
}
