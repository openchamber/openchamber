import { View } from "nsh";

import { DiffViewOptionsMenu } from "../../src/ui/diff-view-options-menu";
import { DIFF_REVIEW_STEP, diffViewOptionsMenuStates } from "../../src/ui/diff-view-options-menu.states";
import { probe } from "../probe";

export function DiffViewOptionsMenuFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {diffViewOptionsMenuStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-row justify-end" style={{ width: state.width, direction: state.direction }}>
          <DiffViewOptionsMenu
            testID={state.id}
            unreviewedOnly={state.unreviewedOnly}
            onChangeUnreviewedOnly={(enabled) => probe(`${state.id}:unreviewed:${enabled}`)()}
            showAllRepositories={state.showAllRepositories}
            onChangeShowAllRepositories={(enabled) => probe(`${state.id}:all-repositories:${enabled}`)()}
            diffWrapLines={state.diffWrapLines}
            onToggleWrapLines={probe(`${state.id}:wrap`)}
            diffHideWhitespace={state.diffHideWhitespace}
            onToggleHideWhitespace={probe(`${state.id}:whitespace`)}
            currentLayoutForAllFiles={state.currentLayoutForAllFiles}
            onLayoutChange={(mode) => probe(`${state.id}:layout:${mode}`)()}
            showExpandCollapseAll={state.showExpandCollapseAll}
            anyExpanded={state.anyExpanded}
            onToggleExpandCollapseAll={state.omitExpandCallback ? undefined : probe(`${state.id}:expand`)}
            showWalkthrough={state.showWalkthrough}
            onOpenWalkthrough={probe(`${state.id}:walkthrough`)}
            foldedReview={
              state.foldedReview
                ? {
                    step: DIFF_REVIEW_STEP,
                    reviewSubmitting: state.foldedReview.reviewSubmitting,
                    onStartReview: probe(`${state.id}:review`),
                    onOpenWalkthrough: probe(`${state.id}:folded-walkthrough`),
                  }
                : undefined
            }
            reviewFolded={state.foldedReview !== undefined && !state.foldedReview.unfolded}
          />
        </View>
      ))}
    </View>
  );
}
