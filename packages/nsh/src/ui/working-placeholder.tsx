import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";

import { agentStatusSignature, formatAgentStatus } from "@/lib/agentStatus";
import type { AgentStatus } from "@/lib/agentStatus";

import { applyPlural, locale, t, template, translate } from "../lib/i18n";
import { dateToLocaleDateString, dateToLocaleTimeString } from "../lib/i18n/intl";
import { formatRetryCountdown, toRetryTargetTimestamp } from "../lib/retryCountdown";
import { ProviderLogo } from "./provider-logo";
import type { ProviderLogoProps } from "./provider-logo";

export type WorkingPlaceholderProps = {
  isWorking: boolean;
  status: AgentStatus | null;
  isGenericStatus?: boolean;
  isWaitingForPermission?: boolean;
  retryInfo?: { attempt?: number; next?: number; resetsAt?: number } | null;
  agentName?: string;
  modelName?: string | null;
  providerId?: string | null;
  thinkingPhrases?: ReadonlyMap<string, string | null>;
  customIcon?: ProviderLogoProps["customIcon"];
  uploadedLogo?: ProviderLogoProps["uploadedLogo"];
  guestLogo?: ProviderLogoProps["guestLogo"];
  testID?: string;
};

const STATUS_DISPLAY_TIME_MS = 1200;
const PERMISSION_STATUS: AgentStatus = { key: "chat.agentStatus.waitingPermission" };

type ShownStatus = { status: AgentStatus; permission: boolean };

function retryLabel(info: NonNullable<WorkingPlaceholderProps["retryInfo"]>, countdown: number | null): string {
  const language = locale();
  const time = countdown !== null && countdown > 0 ? formatRetryCountdown(countdown, language) : null;
  const attempt = info.attempt && info.attempt > 1 ? info.attempt : null;
  const retrying = time && attempt ? t("chat.agentStatus.retry.inAttempt", { time, attempt })
    : time ? t("chat.agentStatus.retry.in", { time })
      : attempt ? t("chat.agentStatus.retry.attempt", { attempt })
        : t("chat.agentStatus.retry");

  const target = info.next ? toRetryTargetTimestamp(info.next) : Date.now();
  if (info.resetsAt === undefined || !(info.resetsAt > target)) return retrying;

  const reset = new Date(info.resetsAt);
  const resetTime = dateToLocaleTimeString(reset, language, { hour: "numeric", minute: "2-digit" });
  const limitReset = reset.toDateString() === new Date().toDateString()
    ? t("chat.agentStatus.limit.today", { time: resetTime })
    : t("chat.agentStatus.limit.later", {
      date: dateToLocaleDateString(reset, language, { month: "short", day: "numeric" }),
      time: resetTime,
    });
  return `${limitReset} · ${retrying}`;
}

export function WorkingPlaceholder(props: WorkingPlaceholderProps) {
  const displayed = signal<ShownStatus | null>(null);
  const countdown = signal<number | null>(null);
  const retryNext = computed(() => props.retryInfo?.next);
  const retryAttempt = computed(() => props.retryInfo?.attempt);
  let shownAt = 0;
  let queued: ShownStatus | null = null;
  let queueTimer: ReturnType<typeof setTimeout> | null = null;

  function clearQueue() {
    if (queueTimer !== null) clearTimeout(queueTimer);
    queueTimer = null;
    queued = null;
  }

  function show(next: ShownStatus) {
    clearQueue();
    shownAt = Date.now();
    displayed.set(next);
  }

  effect(() => {
    const next = retryNext();
    retryAttempt();
    if (!next || next <= 0) {
      countdown.set(null);
      return;
    }

    const target = toRetryTargetTimestamp(next);
    const update = () => countdown.set(Math.ceil(Math.max(0, target - Date.now()) / 1000));
    update();
    const timer = setInterval(update, 500);
    return () => clearInterval(timer);
  });

  effect(() => {
    const { isWorking, status, isGenericStatus, isWaitingForPermission, retryInfo } = props;
    if (!isWorking) {
      clearQueue();
      displayed.set(null);
      return;
    }
    if (retryInfo) {
      clearQueue();
      return;
    }

    const permission = Boolean(isWaitingForPermission);
    const incoming = permission ? PERMISSION_STATUS : status;
    if (!incoming) return;

    const current = untracked(displayed);
    const next = { status: incoming, permission };
    if (!current) {
      show(next);
      return;
    }
    if (permission === current.permission && agentStatusSignature(incoming) === agentStatusSignature(current.status)) return;
    if (isGenericStatus && !permission) return;

    const remaining = STATUS_DISPLAY_TIME_MS - (Date.now() - shownAt);
    if (remaining <= 0) {
      show(next);
      return;
    }

    queued = next;
    queueTimer ??= setTimeout(() => {
      if (queued) show(queued);
    }, remaining);
  });
  cleanup(clearQueue);

  const label = computed(() => {
    if (!props.isWorking) return null;
    if (props.retryInfo) return retryLabel(props.retryInfo, countdown());

    const status = displayed()?.status;
    if (!status) return null;
    const language = locale();
    const thinkingPhrase = status.key === "chat.agentStatus.thinking" && status.seed
      ? props.thinkingPhrases?.get(status.seed)
      : null;
    const raw = template(status.key);
    const counted = status.count === undefined ? raw : applyPlural(raw, status.count, language);
    const phrase = thinkingPhrase ?? counted.replace(/\{name\}/g, () => status.name ?? "");
    return formatAgentStatus(translate, language, status, props.modelName, phrase);
  });

  return (
    <If when={Boolean(label())}>
      <View
        testID={props.testID}
        class="flex-row h-full items-center text-muted-foreground antialiased"
        accessibilityLabel={label() ?? undefined}
        accessibilityLiveRegion={!props.retryInfo && displayed()?.permission ? "assertive" : "polite"}
      >
        {() => {
          const providerId = props.providerId;
          return providerId ? (
            <ProviderLogo
              providerId={providerId}
              alt=""
              fallback={null}
              class={props.customIcon ? "size-[13.4px] shrink-0 ms-[1.3px] me-[7.3px]" : "h-4 w-4 shrink-0 p-[1.3px] me-1.5"}
              customIcon={props.customIcon}
              uploadedLogo={props.uploadedLogo}
              guestLogo={props.guestLogo}
              testID={props.testID ? `${props.testID}-logo` : undefined}
            />
          ) : null;
        }}
        <Text class={props.retryInfo ? "shrink text-start text-[14px] leading-[20px]" : "shrink text-start text-[13px] leading-4"}>
          {label()}
        </Text>
      </View>
    </If>
  );
}
