import { computed, signal, Text, View } from "nsh";

import type { SessionStatus } from "@/lib/opencode/model";
import { formatGoalTokens } from "@/lib/sessionGoalMetadata";
import type { SessionGoalPayload, SessionGoalStatus } from "@/lib/sessionGoalMetadata";
import { sessionGoalStatusColor, sessionGoalStatusLabelKey } from "@/lib/sessionGoalPresentation";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { rem } from "./root-size";
import { Spinner } from "./spinner";
import { toast } from "./toast";
import { Tooltip, TooltipContent } from "./tooltip";

export type SessionGoalRowProps = {
  sessionId: string | null;
  directory?: string;
  goal?: SessionGoalPayload | null;
  enabled?: boolean;
  objectiveContent?: string | null;
  sessionStatus?: SessionStatus;
  waitingForSubagents?: boolean;
  setSessionGoalStatus?: (sessionId: string, directory: string | undefined, status: "active" | "paused") => Promise<void>;
  busy?: boolean;
  testID?: string;
};

const META = `text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-sm max-[1025px]:pointer-coarse:leading-5 text-muted-foreground`;
const statusClass = new Map([
  ["var(--status-info)", "text-status-info"],
  ["var(--surface-muted-foreground)", "text-muted-foreground"],
  ["var(--status-warning)", "text-status-warning"],
  ["var(--status-success)", "text-status-success"],
]);

const pause = {
  icon: "pause",
  label: "chat.goal.action.pause",
  tooltip: "contextTooltips.chat.goalPause",
  next: "paused",
} as const;
const resume = {
  icon: "play",
  label: "chat.goal.action.resume",
  tooltip: "contextTooltips.chat.goalResume",
  next: "active",
} as const;

function actionFor(status: SessionGoalStatus | undefined) {
  if (status === "active") return pause;
  if (status === "paused" || status === "blocked" || status === "budgetLimited") return resume;
  return null;
}

export function SessionGoalRow(props: SessionGoalRowProps) {
  const pending = signal(false);
  const width = signal(0);
  const busy = () => pending() || props.busy === true;
  const goal = computed(() => props.sessionId && props.enabled !== false ? props.goal : null);
  const status = computed(() => goal()?.status);
  const visible = computed(() => Boolean(goal()));
  const paused = () => status() === "paused";
  const evaluating = () => status() === "active" && (!props.sessionStatus || props.sessionStatus.type === "idle");
  const action = computed(() => actionFor(status()));
  const objective = () => {
    const current = goal();
    return current?.objectiveFile ? props.objectiveContent : current?.objective;
  };
  const usage = computed(() => {
    const current = goal();
    if (!current) return null;
    const used = formatGoalTokens(current.tokensUsed);
    if (current.tokenBudget) {
      return t("chat.goal.usage.tokensWithBudget", { used, budget: formatGoalTokens(current.tokenBudget) });
    }
    return current.tokensUsed > 0 ? t("chat.goal.usage.tokens", { used }) : null;
  });
  const waitingLabel = () => t(props.waitingForSubagents ? "chat.goal.status.waitingForSubagents" : "chat.goal.status.evaluating");
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const toggle = async () => {
    const { sessionId, directory, setSessionGoalStatus } = props;
    const next = action()?.next;
    if (!sessionId || !setSessionGoalStatus || !next || busy()) return;
    const failureLabel = t("chat.goal.toast.actionFailed");
    pending.set(true);
    try {
      await setSessionGoalStatus(sessionId, directory, next);
    } catch {
      toast.error(failureLabel);
    } finally {
      pending.set(false);
    }
  };

  return () => visible() ? (
    <View
      testID={props.testID}
      role="group"
      accessibilityLabel={t("chat.goal.row.aria")}
      class={`w-full flex-row min-w-0 items-center gap-2 border-b border-oc-edge ps-3 pe-1.5 h-8 max-[1025px]:pointer-coarse:h-10`}
      onLayout={({ bounds }) => width.set(bounds.size.width)}
    >
      <View class="shrink-0" accessibilityElementsHidden>
        <Icon name="target" class={`size-3.5 ${statusClass.get(sessionGoalStatusColor[status() ?? "active"]) ?? ""}`} />
      </View>
      <Text
        testID={id("objective")}
        class={`${paused() || evaluating() ? "min-w-6" : "min-w-0"} flex-1 truncate text-sm leading-5 text-foreground text-start`}
        tooltip={objective() != null ? <TooltipContent><Text>{objective()}</Text></TooltipContent> : undefined}
      >
        {objective() || t("chat.goal.dialog.titleManage")}
      </Text>
      {evaluating() ? (
        <View testID={id("status-active")} class="flex-row min-w-0 shrink items-center gap-1">
          <Spinner class="size-3 text-muted-foreground" />
          <Text class={`min-w-0 shrink truncate ${META}`} tooltip={<TooltipContent><Text>{waitingLabel()}</Text></TooltipContent>}>
            {waitingLabel()}
          </Text>
        </View>
      ) : (
        <Text testID={id(`status-${status()}`)} class={`shrink-0 whitespace-nowrap ${META}`}>
          {paused() ? t("chat.goal.row.pausedHint") : t(sessionGoalStatusLabelKey[status() ?? "active"])}
        </Text>
      )}
      {usage() && (!paused() || width() >= rem(29.125)) ? (
        <Text
          testID={id("usage")}
          class={`${paused() ? "min-w-0 shrink truncate" : "shrink-0"} tabular-nums ${META}`}
          tooltip={paused() ? <TooltipContent><Text>{usage()}</Text></TooltipContent> : undefined}
        >
          {usage()}
        </Text>
      ) : null}
      {action() ? (
        <Tooltip
          testID={id("tooltip")}
          triggerTestID={id("tooltip-trigger")}
          triggerClass="shrink-0"
          content={<Text>{t((action() ?? pause).tooltip)}</Text>}
          side="top"
          sideOffset={6}
          delay={0}
        >
          <Button
            testID={id("action")}
            variant="ghost"
            size="sm"
            disabled={busy()}
            onPress={() => void toggle()}
            accessibilityLabel={t((action() ?? pause).label)}
            class={`px-2 text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:bg-interactive-hover disabled:text-muted-foreground max-[1025px]:pointer-coarse:h-9`}
          >
            <View class="shrink-0" accessibilityElementsHidden>
              <Icon name={(action() ?? pause).icon} class="size-3" />
            </View>
            <Text>{t((action() ?? pause).label)}</Text>
          </Button>
        </Tooltip>
      ) : null}
    </View>
  ) : null;
}
