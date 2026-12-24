import { cleanup, platform, signal, Text, View } from "nsh";
import type { JSX, ScrollRef } from "nsh";

import type { AutoReviewRun } from "@/stores/useAutoReviewStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Spinner } from "./spinner";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

type SettledStatus = Exclude<AutoReviewRun["status"], "running">;

const RESULT = {
  clean: { icon: "checkbox-circle", class: "text-status-success", labelKey: "chat.autoReview.result.clean" },
  disputed: { icon: "error-warning", class: "text-status-warning", labelKey: "chat.autoReview.result.disputed" },
  limit: { icon: "error-warning", class: "text-status-warning", labelKey: "chat.autoReview.result.limit" },
  failed: { icon: "close-circle", class: "text-status-error", labelKey: "chat.autoReview.result.failed" },
  stopped: { icon: "stop", class: "text-muted-foreground", labelKey: "chat.autoReview.result.stopped" },
} satisfies Record<SettledStatus, { icon: IconName; class: string; labelKey: I18nKey }>;

const TOUCH = platform.idiom === "phone" || platform.idiom === "pad";
const ROW = "min-w-0 flex-row items-center gap-2 ps-3 pe-1.5";
const LABEL = "min-w-0 flex-1 truncate text-start text-[14px] leading-[20px] text-foreground";
const ACTION_COLOR = "text-muted-foreground hover:text-foreground";

export type AutoReviewStripProps = {
  run?: AutoReviewRun | null;
  removeRun?: (originalSessionID: string, directory: string) => Promise<void>;
  defaultUnfolded?: boolean;
  testID?: string;
};

type StripButtonProps = {
  testID?: string;
  label: string;
  hint: string;
  onPress: () => void;
  class: string;
  expanded?: boolean;
  controls?: ScrollRef;
  children?: JSX.Element;
};

function StripButton(props: StripButtonProps) {
  const longPressOpen = signal(false);
  let closeTimer: number | undefined;
  const cancelClose = () => {
    if (closeTimer === undefined) return;
    clearTimeout(closeTimer);
    closeTimer = undefined;
  };
  cleanup(cancelClose);

  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ expanded: props.expanded }}
      accessibilityControls={props.controls}
      onPress={() => {
        longPressOpen.set(false);
        cancelClose();
        props.onPress();
      }}
      delayLongPress={600}
      onLongPress={TOUCH ? () => {
        cancelClose();
        longPressOpen.set(true);
      } : undefined}
      onPressUp={TOUCH ? () => {
        if (!longPressOpen()) return;
        cancelClose();
        closeTimer = setTimeout(() => {
          closeTimer = undefined;
          longPressOpen.set(false);
        }, 1600);
      } : undefined}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          side="top"
          sideOffset={6}
          open={longPressOpen() ? true : undefined}
        >
          <Text>{props.hint}</Text>
        </TooltipContent>
      }
      class={`flex-row items-center justify-center whitespace-nowrap rounded-[7px] focus-visible:bg-interactive-hover h-7 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:h-9 max-[1025px]:pointer-coarse:min-w-9 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[24px] ${props.class}`}
    >
      {props.children ?? <Text>{props.label}</Text>}
    </View>
  );
}

function runID(run: AutoReviewRun) {
  return `${run.originalSessionID}:${run.startedAt}`;
}

export function AutoReviewStrip(props: AutoReviewStripProps) {
  const initialRun = props.run;
  const unfoldedRun = signal(props.defaultUnfolded && initialRun ? runID(initialRun) : null);
  const dispute = signal<ScrollRef | undefined>(undefined);
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const openReview = (run: AutoReviewRun) => {
    const label = t("chat.autoReview.reviewSessionLabel");
    useUIStore.getState().openContextPanelTab(run.directory, {
      mode: "chat",
      dedupeKey: `session:${run.reviewSessionID}`,
      label,
      sessionTitleFallback: label,
      readOnly: true,
    });
  };
  const remove = (run: AutoReviewRun) => {
    void props.removeRun?.(run.originalSessionID, run.directory).catch((error) => {
      console.warn("[auto-review] failed to stop or dismiss the review", error);
      toast.error(t("chat.autoReview.toast.removeFailed"));
    });
  };

  const settledLabel = (labelKey: (typeof RESULT)[SettledStatus]["labelKey"], error?: string) => (
    <Text
      testID={partID("label")}
      class={LABEL}
      tooltip={error ? <Text>{error}</Text> : undefined}
    >
      {t(labelKey)}
      {error ? <Text class="text-muted-foreground">{` · ${error}`}</Text> : null}
    </Text>
  );

  return () => {
    const run = props.run;
    if (!run) return null;

    const result = run.status === "running" ? null : RESULT[run.status];
    const running = result === null;
    const unfolded = () => !running && Boolean(run.dispute) && unfoldedRun() === runID(run);
    const waitingFor = run.step === "review"
      ? "chat.autoReview.status.waitingForReviewer"
      : "chat.autoReview.status.waitingForImplementer";

    return (
      <View testID={props.testID} accessibilityLiveRegion="polite" class="min-w-0 border-b border-oc-edge">
        <View class={`${ROW} ${running ? "h-[31px] max-[1025px]:pointer-coarse:h-[39px]" : "h-8 max-[1025px]:pointer-coarse:h-10"}`}>
          {result ? (
            <View accessibilityElementsHidden class="size-3.5 shrink-0">
              <Icon name={result.icon} class={`size-3.5 ${result.class}`} />
            </View>
          ) : <Spinner class="size-3.5 text-muted-foreground" />}
          {result ? (
            run.dispute ? (
              <StripButton
                testID={partID("disclosure")}
                label={t(result.labelKey) + (run.error ? ` · ${run.error}` : "")}
                hint={t(unfolded() ? "contextTooltips.chat.disputeHide" : "contextTooltips.chat.disputeShow")}
                expanded={unfolded()}
                controls={unfolded() ? dispute() : undefined}
                onPress={() => unfoldedRun.set(unfolded() ? null : runID(run))}
                class="min-w-0 flex-1 shrink justify-start gap-2 px-0 font-normal"
              >
                {settledLabel(result.labelKey, run.error)}
                <View accessibilityElementsHidden class="size-4 shrink-0">
                  <Icon name={unfolded() ? "arrow-up-s" : "arrow-down-s"} class="size-4 text-muted-foreground" />
                </View>
              </StripButton>
            ) : settledLabel(result.labelKey, run.error)
          ) : (
            <Text testID={partID("label")} class={LABEL}>
              {t("chat.autoReview.title")}
              <Text class="text-muted-foreground">{` · ${t(waitingFor)}`}</Text>
            </Text>
          )}
          <StripButton
            testID={partID("open")}
            label={t("chat.autoReview.actions.open")}
            hint={t("contextTooltips.chat.reviewOpen")}
            onPress={() => openReview(run)}
            class={`shrink-0 px-2.5 font-medium ${ACTION_COLOR}`}
          />
          <StripButton
            testID={partID(running ? "stop" : "dismiss")}
            label={t(running ? "chat.autoReview.actions.stop" : "chat.autoReview.actions.dismiss")}
            hint={t(running ? "contextTooltips.chat.reviewStop" : "contextTooltips.chat.reviewDismiss")}
            onPress={() => remove(run)}
            class={`shrink-0 px-2.5 font-medium ${running ? "text-status-error/80 hover:text-status-error" : ACTION_COLOR}`}
          />
        </View>
        {unfolded() ? (
          <ScrollableOverlay
            testID={partID("dispute")}
            ref={(ref) => dispute.set(ref)}
            outerClass="max-h-48"
            class="max-h-48 shrink"
            contentClass="ps-8 pe-3 pb-2"
            fillContainer={false}
            disableHorizontal
          >
            <Text class="whitespace-pre-wrap break-words text-start text-[14px] leading-[20px] text-muted-foreground">
              {run.dispute}
            </Text>
          </ScrollableOverlay>
        ) : null}
      </View>
    );
  };
}
