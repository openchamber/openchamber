import { host, platform, signal, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { direction, locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ReviewFlowDialog } from "../../src/ui/review-flow-dialog";
import { REVIEW_FLOW_FRAME, reviewFlowFixtureState } from "../../src/ui/review-flow-dialog.states";
import { probe } from "../probe";

export function ReviewFlowDialogFixture() {
  const state = reviewFlowFixtureState(String(host.params.state ?? host.params.unit ?? ""));
  const targetLocale = state.locale ?? "en";
  if (targetLocale !== locale()) void showLocale(targetLocale);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  useConfigStore.setState({
    ...state.config,
    loadProviders: async (options) => probe(`loadProviders:${JSON.stringify(options)}`)(),
    loadAgents: async (options) => {
      probe(`loadAgents:${JSON.stringify(options)}`)();
      return true;
    },
  });
  const open = signal(state.open !== false);
  const submitting = signal(state.submitting === true);
  const offer = state.held ? {
    held: true,
    allows: (providerID: string) => state.held?.includes(providerID) === true,
    fallbackModel: state.fallbackModel ?? null,
  } : undefined;
  return (
    <View testID="fixture" class="self-start items-start bg-background text-foreground" style={{ ...REVIEW_FLOW_FRAME, width: state.width ?? REVIEW_FLOW_FRAME.width, direction: direction() }}>
      {() => locale() === targetLocale ? (
        <>
          {state.open === false || !open() ? (
            <Button
              testID={`${state.id}-open`}
              label={t("diffView.reviewDialog.title")}
              onPress={() => open.set(true)}
            />
          ) : null}
          <ReviewFlowDialog
            testID={state.id}
            open={open()}
            onOpenChange={(next) => {
              probe(`onOpenChange:${next}`)();
              open.set(next);
            }}
            projectDirectory={state.projectDirectory}
            submitting={submitting()}
            onConfirm={(execution) => {
              probe(`onConfirm:${JSON.stringify(execution)}`)();
              submitting.set(true);
            }}
            loadAgentsStoreAgents={probe("loadAgentsStoreAgents")}
            catalogDirectory={state.catalogDirectory}
            autoReviewAvailable={state.autoReviewAvailable}
            spaceModelOffer={offer}
          />
        </>
      ) : null}
    </View>
  );
}
