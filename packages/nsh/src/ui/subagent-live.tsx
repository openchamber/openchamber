import { computed, effect, signal, Text } from "nsh";
import type { JSX } from "nsh";
import { DEFAULT_CONTEXT_LIMIT } from "@/components/chat/work-status/contextUsage";
import type { SubagentActivity } from "@/components/chat/work-status/subagentActivity";
import { formatSessionActivityDuration } from "@/components/session/sessionActivityDurationFormat";
import type { Message, Session } from "@/lib/opencode/model";
import { findAnsweringModelKey, findSessionModelKey, limitsForAnsweringModel } from "@/lib/routing/contextWindowLimits";
import { findLatestContextFill } from "@/stores/utils/tokenUtils";

import { locale, t, translate } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { formatRetryCountdown, toRetryTargetTimestamp } from "../lib/retryCountdown";
import { clockStep } from "./clock";

export type SubagentLiveActivity =
  | Exclude<SubagentActivity, { kind: "tool" | "waiting" }>
  | { kind: "tool"; since: number; call: string }
  | { kind: "waiting"; since: number; lastCall?: string };

export type SubagentActivityTextProps = {
  childId: string;
  directory: string | null;
  identity: string;
  quiet?: JSX.Element;
  alertsOnly?: boolean;
  activity?: SubagentLiveActivity | null;
};

export type SubagentContextValueProps = {
  child: Session;
  directory: string | null;
  messages?: readonly Message[];
  providers?: Parameters<typeof limitsForAnsweringModel>[1];
  usageTone?: "safe" | "warn" | "critical";
  testID?: string;
};

const TOOL_ELAPSED_SHOWN_MS = 10_000;
const SILENCE_SHOWN_MS = 90_000;
const contextDigits = new NumberFormat("en", { useGrouping: false });

function activityText(activity: SubagentLiveActivity, now: number, retryTarget: number | null) {
  switch (activity.kind) {
    case "retry": {
      const seconds = retryTarget === null ? 0 : Math.ceil(Math.max(0, retryTarget - now) / 1000);
      const time = seconds > 0 ? formatRetryCountdown(seconds, locale()) : null;
      const attempt = activity.attempt ?? 0;
      const retrying = time && attempt > 1 ? t("chat.agentStatus.retry.inAttempt", { time, attempt })
        : time ? t("chat.agentStatus.retry.in", { time })
          : attempt > 1 ? t("chat.agentStatus.retry.attempt", { attempt })
            : t("chat.agentStatus.retry");
      return { text: activity.error ? `${activity.error} · ${retrying}` : retrying, warning: true };
    }
    case "tool": {
      const elapsed = now - activity.since;
      return {
        text: elapsed >= TOOL_ELAPSED_SHOWN_MS
          ? `${activity.call} · ${formatSessionActivityDuration(elapsed, translate)}`
          : activity.call,
        warning: false,
      };
    }
    case "thinking":
      return { text: t("chat.workStatus.subagent.activity.thinking"), warning: false };
    case "writing":
      return { text: t("chat.workStatus.subagent.activity.writing"), warning: false };
    case "waiting": {
      const quiet = now - activity.since;
      if (quiet >= SILENCE_SHOWN_MS) {
        return { text: t("chat.workStatus.subagent.activity.silent", { time: formatSessionActivityDuration(quiet, translate) }), warning: true };
      }
      return activity.lastCall ? { text: activity.lastCall, warning: false } : null;
    }
  }
}

export function SubagentActivityText(props: SubagentActivityTextProps) {
  const activity = () => {
    const current = props.activity;
    if (props.alertsOnly && current?.kind !== "retry" && current?.kind !== "waiting") return null;
    return current;
  };
  const ticking = () => {
    const kind = activity()?.kind;
    return kind === "tool" || kind === "waiting" || kind === "retry";
  };
  const step = clockStep(ticking, "second");
  const now = signal(Date.now());
  const retryTarget = computed(() => {
    const current = activity();
    return current?.kind === "retry" && current.at !== null && current.at > 0 ? toRetryTargetTimestamp(current.at) : null;
  });
  effect(() => {
    if (!ticking()) return;
    step();
    now.set(Date.now());
  });

  const line = computed(() => {
    const current = activity();
    const result = current ? activityText(current, ticking() ? now() : 0, retryTarget()) : null;
    return props.alertsOnly && !result?.warning ? null : result;
  });
  const quiet = () => {
    const fallback = props.quiet === undefined ? props.identity : props.quiet;
    if (fallback === "" || fallback === null || fallback === true || fallback === false) return null;
    return Object(fallback) === fallback ? fallback : <Text>{fallback}</Text>;
  };
  return () => {
    const result = line();
    if (!result) return quiet();
    return (
      <Text class={result.warning ? "text-status-warning" : undefined}>
        {result.text}
        {props.identity ? (result.warning
          ? <Text class="text-muted-foreground">{` · ${props.identity}`}</Text>
          : ` · ${props.identity}`) : null}
      </Text>
    );
  };
}

export function SubagentContextValue(props: SubagentContextValueProps) {
  const rounded = computed(() => {
    const messages = props.messages ?? [];
    const fill = findLatestContextFill(messages);
    if (fill?.state !== "measured") return null;
    const providers = props.providers ?? [];
    const limit = limitsForAnsweringModel(findAnsweringModelKey(messages), providers).context
      || limitsForAnsweringModel(findSessionModelKey(props.child), providers).context
      || DEFAULT_CONTEXT_LIMIT;
    return Math.round((fill.totalTokens / limit) * 100);
  });
  const color = () => props.usageTone === "critical" ? "text-status-error"
    : props.usageTone === "warn" ? "text-status-warning"
      : "text-muted-foreground";

  return () => {
    const percent = rounded();
    if (percent === null) return null;
    return (
      <Text
        testID={props.testID}
        class={`text-[0.6875rem] leading-4 ${color()}`}
        style={{ direction: "ltr", writingDirection: "ltr" }}
        accessibilityLabel={t("chat.workStatus.subagent.contextAria", { percent })}
      >
        {`${contextDigits.format(percent)}%`}
      </Text>
    );
  };
}
