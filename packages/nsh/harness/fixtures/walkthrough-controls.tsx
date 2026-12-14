import { View } from "nsh";
import type { JSX } from "nsh";

import { t } from "../../src/lib/i18n";
import {
  WalkthroughBanners,
  WalkthroughEmptyState,
  WalkthroughExportMenu,
  WalkthroughGenerateButton,
  WalkthroughLanguagePicker,
  WalkthroughOptions,
  WalkthroughStepMenu,
} from "../../src/ui/walkthrough-controls";
import type { WalkthroughControlsReview } from "../../src/ui/walkthrough-controls";
import { BLOCKED_TEXT_KEYS, walkthroughControlsStates, walkthroughResultOf } from "../../src/ui/walkthrough-controls.states";
import type { WalkthroughControlsState } from "../../src/ui/walkthrough-controls.states";
import { probe } from "../probe";

const INLINE: ReadonlySet<WalkthroughControlsState["component"]> = new Set(["language", "generate", "steps", "export"]);

const BLOCKED = { reason: "empty-diff" as const, model: undefined, requiredChars: undefined, availableChars: undefined };

const reviewOf = (state: WalkthroughControlsState): WalkthroughControlsReview => {
  const data = state.review;
  return {
    entry: { status: data.status, stage: data.stage, result: data.result },
    view: walkthroughResultOf(data),
    blocked: data.blocked ? BLOCKED : undefined,
    showStages: false,
    isGenerating: data.isGenerating,
    regenerateBlocked: data.regenerateBlocked ? BLOCKED : undefined,
    errorMessage: data.errorMessage ?? undefined,
    languageMissing: data.languageMissing,
    modelMissing: data.modelMissing,
    shownLocale: data.languageMissing ? "en" : undefined,
    activeLanguage: data.activeLanguage,
    selectLanguage: probe(`${state.id}-language`),
    activeModelId: data.activeModelId,
    activeProviderId: data.activeProviderId ?? "",
    modelProviders: [],
    isStructuredOutputCapable: () => true,
    selectModel: probe(`${state.id}-model`),
    generateDisabled: data.generateDisabled,
    handleGenerate: probe(`${state.id}-generate`),
    cancel: probe(`${state.id}-cancel`),
    activeStopId: data.activeStopId,
    activeStopPosition: data.activeStopPosition,
    handleSelectStop: probe(`${state.id}-stop`),
  };
};

function Case(props: { state: WalkthroughControlsState }): JSX.Element {
  const state = props.state;
  const review = reviewOf(state);
  switch (state.component) {
    case "language":
      return <WalkthroughLanguagePicker testID={state.id} review={review} size={state.size} />;
    case "generate":
      return <WalkthroughGenerateButton testID={state.id} review={review} hasView={state.hasView ?? false} onActed={probe(`${state.id}-acted`)} />;
    case "steps":
      return review.view ? <WalkthroughStepMenu testID={state.id} review={review} view={review.view} size={state.size} /> : null;
    case "banners":
      return (
        <WalkthroughBanners
          testID={state.id}
          review={review}
          view={review.view}
          regenerateBlockedText={{ title: t(BLOCKED_TEXT_KEYS.title), description: t(BLOCKED_TEXT_KEYS.description) }}
        />
      );
    case "empty":
      return <WalkthroughEmptyState testID={state.id} review={review} size={state.size} onOpenGuide={probe(`${state.id}-guide`)} />;
    case "export":
      return <WalkthroughExportMenu testID={state.id} review={review} onExport={probe(`${state.id}-export`)} />;
    case "options":
      return (
        <WalkthroughOptions
          testID={state.id}
          review={review}
          hasView={state.hasView ?? false}
          size={state.size}
          onOpenChanges={probe(`${state.id}-changes`)}
          allStopsCollapsed={false}
          onToggleAllStopsCollapsed={probe(`${state.id}-collapse`)}
          onActed={probe(`${state.id}-acted`)}
          onExport={probe(`${state.id}-export`)}
          onOpenGuide={probe(`${state.id}-guide`)}
        />
      );
  }
}

export function WalkthroughControlsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {walkthroughControlsStates.map((state) => (
        <View
          testID={`${state.id}-frame`}
          class={INLINE.has(state.component) ? "flex-col items-start" : "flex-col"}
          style={{ width: state.width, direction: state.direction }}
        >
          <Case state={state} />
        </View>
      ))}
    </View>
  );
}
