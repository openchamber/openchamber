import { cleanup, effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { LaneStatus } from "@/lib/multirun/laneStatus";
import type { LaneSummary } from "@/lib/multirun/useLaneSummaries";
import type { Session } from "@/lib/opencode/model";
import { getSessionGoal, type SessionGoalStatus } from "@/lib/sessionGoalMetadata";
import { sessionGoalMarkLabelKey } from "@/lib/sessionGoalPresentation";

import { translate, t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import { cx } from "./class-names";
import { DiffCount } from "./diff-count/diff-count";
import { Icon } from "./icon";
import { LaneStatusIcon } from "./lane-status-icon";
import { ProviderLogo } from "./provider-logo";
import { SessionActivityIndicator } from "./session-activity-indicator";
import { TooltipContent, TooltipView } from "./tooltip";

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";

const GOAL_COLOR = {
  active: "text-status-info",
  paused: "text-surface-muted-foreground",
  blocked: "text-status-warning",
  budgetLimited: "text-status-warning",
  complete: "text-status-success",
} satisfies Record<SessionGoalStatus, string>;

const formatCost = (cost: number) => new NumberFormat(undefined, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cost);

const formatDuration = (milliseconds: number): string => {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
};

const tip = (text: string) => <TooltipContent side="top"><Text>{text}</Text></TooltipContent>;

function LaneDuration(props: { session: Session; busy: boolean; testID?: string }) {
  const now = signal(Date.now());
  let timer: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  effect(() => {
    stop();
    if (!props.busy) return;
    now.set(Date.now());
    timer = setInterval(() => now.set(Date.now()), 1000);
  });
  cleanup(stop);
  return () => {
    const end = props.busy ? now() : props.session.time.idle;
    if (!end) return null;
    return (
      <View testID={props.testID} class="flex-row items-center gap-1">
        <Icon name="time" class="size-3" />
        <Text>{formatDuration(end - props.session.time.created)}</Text>
      </View>
    );
  };
}

export type RunLaneCardProps = {
  session: Session;
  providerID: string;
  modelLabel: string;
  variantLabel: string | null;
  isFusion: boolean;
  busy: boolean;
  status: LaneStatus;
  unread: boolean;
  summary: LaneSummary | undefined;
  fuseSource: { checked: boolean; selectable: boolean } | null;
  hasWorktree: boolean;
  onToggleFuseSource: () => void;
  onKeep?: () => void;
  onDetach: () => void;
  onArchive: () => void;
  actionsDisabled: boolean;
  onOpenChat: () => void;
  onOpenDiff: () => void;
  testID?: string;
};

export function RunLaneCard(props: RunLaneCardProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return () => {
    const { session, status, busy, fuseSource } = props;
    const reply = props.summary?.reply;
    const diff = props.summary?.diff;
    const excluded = fuseSource !== null && !fuseSource.checked;
    const goal = getSessionGoal(session);
    const replyText = reply?.state === "ready" ? reply.text : "";

    let body: JSX.Element;
    if (status === "permission") body = <Text class="text-foreground">{t("multirun.overview.card.body.permission")}</Text>;
    else if (status === "question") body = <Text class="text-foreground">{t("multirun.overview.card.body.question")}</Text>;
    else if (busy) body = <Text class="italic text-muted-foreground">{t("multirun.overview.card.working")}</Text>;
    else if (status === "failed") {
      const error = reply?.state === "ready" ? reply.error : null;
      body = <Text class="text-status-error">{error ?? t("multirun.overview.card.body.failed")}</Text>;
    } else if (status === "notStarted") body = <Text class="text-muted-foreground">{t("multirun.overview.card.body.notStarted")}</Text>;
    else if (!reply || reply.state === "loading") body = <Text class="text-muted-foreground">{"…"}</Text>;
    else if (reply.state === "error") body = <Text class="text-muted-foreground">{t("multirun.overview.card.replyUnavailable")}</Text>;
    else if (!replyText) {
      body = <Text class="text-muted-foreground">{status === "stopped" ? t("multirun.overview.card.body.stopped") : t("multirun.overview.card.noReply")}</Text>;
    } else body = <Text>{replyText}</Text>;

    let changes: JSX.Element = null;
    if (diff?.state === "ready") {
      changes = diff.stat.files === 0
        ? <Text>{t("multirun.overview.card.noChanges")}</Text>
        : (
          <View class="flex-row items-center gap-1">
            <DiffCount added={diff.stat.insertions} removed={diff.stat.deletions} />
            <Text>
              {`· ${diff.stat.files === 1
                ? t("multirun.overview.card.filesSingle", { count: diff.stat.files })
                : t("multirun.overview.card.filesPlural", { count: diff.stat.files })}`}
            </Text>
          </View>
        );
    } else if (diff?.state === "error") {
      changes = <Text>{t("multirun.overview.card.changesUnavailable")}</Text>;
    }

    const goalLabel = goal ? translate(sessionGoalMarkLabelKey[goal.status]) : null;
    const selectable = fuseSource?.selectable !== false;

    return (
      <View
        testID={props.testID}
        role={fuseSource ? "checkbox" : undefined}
        focusable={fuseSource ? true : undefined}
        accessibilityState={fuseSource ? { checked: fuseSource.checked, disabled: !selectable } : undefined}
        accessibilityLabel={fuseSource ? t("multirun.overview.card.selectAria", { name: props.modelLabel }) : undefined}
        onPress={fuseSource ? props.onToggleFuseSource : undefined}
        class={cx(
          "relative flex-col gap-2 rounded-xl border bg-surface-elevated border-border p-3 transition-colors hover:border-interactive-border-hover focus-visible:ring-2 focus-visible:ring-ring",
          props.isFusion ? "w-full" : "min-h-[184px] grow",
          props.isFusion && "border-primary-base/35",
          fuseSource && "cursor-pointer",
          fuseSource?.checked && "border-primary-base",
          excluded && "opacity-50",
          fuseSource && !selectable && "cursor-not-allowed",
        )}
      >
        <View class="min-w-0 flex-row items-center gap-2">
          <ProviderLogo providerId={props.providerID} class="h-4 w-4 shrink-0" />
          <Text class="min-w-0 truncate text-[13.5px] leading-[20px] font-semibold text-foreground">{props.modelLabel}</Text>
          {props.variantLabel ? (
            <View class="shrink-0 rounded border border-border px-1">
              <Text class={cx(MICRO, "text-muted-foreground")}>{props.variantLabel}</Text>
            </View>
          ) : null}
          {goal && goalLabel ? (
            <TooltipView testID={part("goal")} role="image" accessibilityLabel={goalLabel} tooltip={tip(goalLabel)} class="shrink-0 flex-row items-center">
              <Icon name="target" class={cx("size-3.5", GOAL_COLOR[goal.status])} />
            </TooltipView>
          ) : null}
          <View class="ms-auto shrink-0 flex-row items-center">
            {fuseSource ? (
              <View
                accessibilityElementsHidden
                class={cx(
                  "size-4 items-center justify-center rounded border",
                  fuseSource.checked ? "border-primary-base bg-primary-base text-primary-foreground" : "border-interactive-border-hover",
                )}
              >
                {fuseSource.checked ? <Icon name="check" class="size-3" /> : null}
              </View>
            ) : (
              <View class="flex-row items-center gap-1.5">
                {props.unread && status !== "working" ? <SessionActivityIndicator state="unread" /> : null}
                <LaneStatusIcon status={status} />
              </View>
            )}
          </View>
        </View>
        <Text testID={part("body")} class={cx(META, "text-foreground", props.isFusion ? "line-clamp-4" : "line-clamp-5 flex-1")}>{body}</Text>
        <View testID={part("meta")} class={cx("flex-row flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground", MICRO)}>
          {changes}
          <LaneDuration testID={part("duration")} session={session} busy={busy} />
          {session.cost > 0 ? <Text>{formatCost(session.cost)}</Text> : null}
        </View>
        {fuseSource ? null : (
          <View testID={part("actions")} class="flex-row items-center gap-1.5">
            <Button testID={part("open-chat")} variant="outline" size="xs" onPress={props.onOpenChat}>
              <Icon name="chat-3" class="size-3.5" />
              <Text>{t("multirun.overview.card.openChat")}</Text>
            </Button>
            {props.onKeep ? (
              <Button testID={part("keep")} variant="outline" size="xs" onPress={props.onKeep}>
                <Icon name="check" class="size-3.5" />
                <Text>{t("multirun.overview.card.keep")}</Text>
              </Button>
            ) : null}
            {props.hasWorktree && diff?.state === "ready" && diff.stat.files > 0 ? (
              <Button testID={part("diff")} variant="ghost" size="xs" onPress={props.onOpenDiff}>
                <Icon name="arrow-left-right" class="size-3.5" />
                <Text>{t("multirun.overview.card.diff")}</Text>
              </Button>
            ) : null}
            <View class="ms-auto flex-row items-center gap-0.5">
              <TooltipView class="flex-row" tooltip={tip(t("multirun.overview.card.detachHint"))}>
                <Button
                  testID={part("detach")}
                  variant="ghost"
                  size="icon"
                  class="size-6 text-muted-foreground hover:text-foreground"
                  disabled={props.actionsDisabled}
                  accessibilityLabel={t("multirun.overview.card.detach")}
                  onPress={props.onDetach}
                >
                  <Icon name="external-link" class="size-3.5" />
                </Button>
              </TooltipView>
              <TooltipView class="flex-row" tooltip={tip(t("multirun.overview.card.archive"))}>
                <Button
                  testID={part("archive")}
                  variant="ghost"
                  size="icon"
                  class="size-6 text-muted-foreground hover:text-foreground"
                  disabled={props.actionsDisabled}
                  accessibilityLabel={t("multirun.overview.card.archive")}
                  onPress={props.onArchive}
                >
                  <Icon name="inbox-archive" class="size-3.5" />
                </Button>
              </TooltipView>
            </View>
          </View>
        )}
      </View>
    );
  };
}
