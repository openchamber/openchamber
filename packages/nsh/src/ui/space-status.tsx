import { Text, View } from "nsh";

import { SPACE_ACTION_TEXT } from "@/components/session/spaces/spaceActionText";
import { spaceFailureText } from "@/components/session/spaces/spaceFailureText";
import { SPACE_LOGIN_NAMES } from "@/lib/spaces/model-access";
import { spaceAccessNoticeOf } from "@/lib/spaces/space-access";
import { runSpaceAction, spaceConditionOf } from "@/lib/spaces/space-repair";
import type { SpaceCondition } from "@/lib/spaces/space-repair";
import { providerGrantOf } from "@/lib/spaces/spaces-api";
import type { SpaceCreationStep, SpaceEntry, SpaceFailure } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import type { SpaceAction, SpaceActionState, SpaceMark } from "@/lib/spaces/spaces-store";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { t, translate } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Icon } from "./icon";
import { Spinner } from "./spinner";

const STEP_TEXT = {
  checking_place: "spaces.group.step.checkingPlace",
  creating: "spaces.group.step.creating",
  downloading_image: "spaces.group.step.downloadingImage",
  preparing_tools: "spaces.group.step.preparingTools",
  setting_network: "spaces.group.step.settingNetwork",
  bringing_code: "spaces.group.step.bringingCode",
  giving_access: "spaces.group.step.givingAccess",
} as const satisfies Record<Exclude<SpaceCreationStep, "ready">, string>;

const BUSY_TEXT = {
  start: "spaces.group.busy.start",
  stop: "spaces.group.busy.stop",
  restart_opencode: "spaces.group.busy.restartOpenCode",
  restart: "spaces.group.busy.restart",
  setup: "spaces.group.busy.setup",
  remove: "spaces.group.busy.remove",
} as const satisfies Record<SpaceAction, string>;

const FAILED_TEXT = {
  start: "spaces.group.actionFailed.start",
  stop: "spaces.group.actionFailed.stop",
  restart_opencode: "spaces.group.actionFailed.restartOpenCode",
  restart: "spaces.group.actionFailed.restart",
  setup: "spaces.group.actionFailed.setup",
  remove: "spaces.group.actionFailed.remove",
} as const satisfies Record<SpaceAction, string>;

const STATE_LINE = {
  container_gone: { text: "spaces.group.state.containerGone", tone: "warning", action: "remove" },
  gatekeeper_gone: { text: "spaces.group.state.gatekeeperGone", tone: "error", action: "remove" },
  stopped: { text: "spaces.group.state.stopped", tone: "stopped", action: "start" },
  stopped_idle: { text: "spaces.group.state.stoppedIdle", tone: "stopped", action: "start" },
  damaged: { text: "spaces.group.state.damaged", tone: "warning", action: "restart" },
  not_answering: { text: "spaces.group.state.notAnswering", tone: "warning", action: "restart" },
} as const satisfies Record<Exclude<SpaceCondition["kind"], "busy" | "action_failed" | "unreachable">, {
  text: string; tone: StatusTone; action: SpaceAction;
}>;

type StatusTone = "note" | "busy" | "stopped" | "warning" | "error";
const TONE_RANK = { note: 0, busy: 1, stopped: 2, warning: 3, error: 4 } satisfies Record<StatusTone, number>;
const TONE_CLASS = {
  note: "text-muted-foreground",
  busy: "text-muted-foreground",
  stopped: "text-muted-foreground",
  warning: "text-status-warning",
  error: "text-status-error",
} satisfies Record<StatusTone, string>;

type StatusLine = { tone: StatusTone; text: string; action?: { label: string; run: () => void } };

type SpaceStatusData = {
  spaceId: string;
  className?: string;
  testID?: string;
  entry?: SpaceEntry;
  mark?: SpaceMark;
  action?: SpaceActionState;
  spaceCondition?: SpaceCondition | null;
  spaceAccessNotice?: ReturnType<typeof spaceAccessNoticeOf>;
  providerGrants?: ReadonlyMap<string, ReturnType<typeof providerGrantOf>>;
  spaceFailureText?: { creation?: string; action?: string; access?: readonly string[] };
};

export type SpaceStatusMarkProps = SpaceStatusData;

export type SpaceStatusLinesProps = SpaceStatusData & {
  hideStopped?: boolean;
  centered?: boolean;
  onAction?: () => void;
  runSpaceAction?: (spaceId: string, action: SpaceAction) => void | Promise<void>;
  openDeleteDialog?: (spaceId: string) => void;
  openAccessDialog?: (spaceId: string, providerId: string | null) => void;
  openSetupOutputDialog?: (spaceId: string) => void;
};

const MAX_COMMAND_SHOWN = 80;
function shownCommand(command: string): string {
  const lines = command.trim().split("\n");
  const first = lines[0] ?? "";
  return first.length > MAX_COMMAND_SHOWN || lines.length > 1 ? `${first.slice(0, MAX_COMMAND_SHOWN)}…` : first;
}

function failureReason(failure: SpaceFailure, text?: string, name?: string): string {
  return text ?? spaceFailureText(translate, failure, name === undefined ? undefined : { name });
}

type StatusFacts = Pick<SpaceStatusData, "entry" | "mark" | "action" | "spaceCondition" | "spaceAccessNotice">;

function statusFacts(props: SpaceStatusData): () => StatusFacts {
  const storedEntry = select(useSpacesStore, (state) => state.journey?.get(props.spaceId));
  const storedMark = select(useSpacesStore, (state) => state.spaces.get(props.spaceId));
  const storedAction = select(useSpacesStore, (state) => state.actions.get(props.spaceId));
  return () => {
    if (props.entry || props.mark || props.action || props.spaceCondition || props.spaceAccessNotice) return props;
    const entry = storedEntry();
    const mark = storedMark();
    const action = storedAction();
    return { entry, mark, action, spaceCondition: spaceConditionOf(entry, mark, action), spaceAccessNotice: spaceAccessNoticeOf(entry) };
  };
}

function statusLines(props: SpaceStatusLinesProps, facts: StatusFacts, catalog: ReturnType<typeof useConfigStore.getState>["providers"]): StatusLine[] {
  const { spaceId } = props;
  const { entry, mark, action, spaceCondition: condition, spaceAccessNotice: notice } = facts;
  const store = () => useSpacesStore.getState();
  const act = (next: SpaceAction) => void (props.runSpaceAction ?? runSpaceAction)(spaceId, next);
  const loginOf = (providerId: string) => (props.providerGrants ? props.providerGrants.get(providerId) : providerGrantOf(entry?.grants ?? [], providerId))?.kind === "login";
  const providerName = (providerId: string) => catalog.find((provider) => provider.id === providerId)?.name ?? providerId;
  const repair = (next: SpaceAction): StatusLine["action"] => ({
    label: t(SPACE_ACTION_TEXT[next]),
    run: () => {
      if (next !== "remove") act(next);
      else if (props.openDeleteDialog) props.openDeleteDialog(spaceId);
      else store().openDeleteDialog(spaceId);
    },
  });
  const grant = (providerId: string | null): StatusLine["action"] => ({
    label: t("spaces.group.access.give"),
    run: () => {
      if (props.openAccessDialog) props.openAccessDialog(spaceId, providerId);
      else store().openAccessDialog(spaceId, providerId);
    },
  });

  if (entry?.state === "preparing" && entry.step && entry.step !== "ready" && entry.step !== "failed") {
    return [{ tone: "busy", text: t(STEP_TEXT[entry.step]) }];
  }
  if (condition?.kind === "busy") return [{ tone: "busy", text: t(BUSY_TEXT[condition.action]) }];
  if (entry?.state === "failed") {
    const reason = entry.failure ? failureReason(entry.failure, props.spaceFailureText?.creation) : t("spaces.group.failedNoReason");
    const failed = t("spaces.group.failed", { reason });
    const remove = { label: t("spaces.group.remove"), run: () => act("remove") };
    return action?.kind === "failed"
      ? [{ tone: "error", text: failed }, { tone: "error", text: t("spaces.group.removeFailed", { reason: failureReason(action.failure, props.spaceFailureText?.action) }), action: remove }]
      : [{ tone: "error", text: failed, action: remove }];
  }
  if (condition?.kind === "action_failed") {
    const { action: next, failure } = condition;
    if (next === "setup" && (failure.code === "space_setup_no_commands" || failure.code === "space_setup_shared_skipped")) {
      return [{ tone: "note", text: t(failure.code === "space_setup_no_commands" ? "spaces.group.setup.noCommands" : "spaces.group.setup.sharedSkipped") }];
    }
    return [{ tone: "error", text: t(FAILED_TEXT[next], { reason: failureReason(failure, props.spaceFailureText?.action) }), action: repair(next) }];
  }
  if (condition?.kind === "unreachable") {
    if (condition.gone) return [{ tone: "warning", text: t("spaces.group.state.machineRemoved"), action: repair("remove") }];
    if (condition.machine === null) {
      return [{
        tone: "warning",
        text: t("spaces.group.state.dockerNotRunning"),
        action: { label: t("spaces.group.state.openDockerSettings"), run: () => useUIStore.getState().openSettingsAt("isolated-spaces") },
      }];
    }
    return [{ tone: "warning", text: t("spaces.group.state.unreachableMachine", { machine: condition.machine }) }];
  }
  if (condition) {
    const line = STATE_LINE[condition.kind];
    return [{ tone: line.tone, text: t(line.text), action: repair(line.action) }];
  }

  const lines: StatusLine[] = [];
  const setup = entry?.state === "running" ? entry.setup : null;
  if (setup?.state === "running") {
    lines.push({ tone: "busy", text: t("spaces.group.setup.running", { current: setup.index + 1, total: setup.total, command: shownCommand(setup.command) }) });
  } else if (setup?.state === "interrupted") {
    lines.push({ tone: "warning", text: t("spaces.group.setup.interrupted"), action: { label: t("spaces.group.setup.runAgain"), run: () => act("setup") } });
  } else if (setup?.state === "failed") {
    lines.push({
      tone: "warning",
      text: t(setup.timedOut ? "spaces.group.setup.timedOut" : "spaces.group.setup.failed", { command: shownCommand(setup.command) }),
      action: {
        label: t("spaces.group.setup.output"),
        run: () => {
          if (props.openSetupOutputDialog) props.openSetupOutputDialog(spaceId);
          else store().openSetupOutputDialog(spaceId);
        },
      },
    });
  }

  const failures = entry?.accessFailures ?? [];
  if (failures.length > 0) {
    for (const [index, failure] of failures.entries()) {
      const reason = failureReason(failure, props.spaceFailureText?.access?.[index], SPACE_LOGIN_NAMES.get(failure.provider) ?? providerName(failure.provider));
      lines.push({ tone: "warning", text: t("spaces.group.accessMissing", { provider: providerName(failure.provider), reason }), action: grant(failure.provider) });
    }
  } else if (notice?.kind === "needs_again") {
    for (const providerId of notice.providers) {
      const text = loginOf(providerId)
        ? t("spaces.group.access.loginNeedsAgain", { name: SPACE_LOGIN_NAMES.get(providerId) ?? providerName(providerId) })
        : t("spaces.group.access.needsAgain", { provider: providerName(providerId) });
      lines.push({ tone: "warning", text, action: grant(providerId) });
    }
  } else if (notice?.kind === "no_model") {
    lines.push({ tone: "warning", text: t("spaces.group.access.noModel"), action: grant(null) });
  } else if (notice?.kind === "unknown") {
    lines.push({ tone: "note", text: t("spaces.group.access.unknown") });
  }

  if (mark && mark.state !== "complete") lines.push({ tone: "warning", text: t("sessions.sidebar.group.spaceStale") });
  return lines;
}

const STATUS_ICON = { error: "error-warning", stopped: "stop", note: "information", warning: "alert" } as const;

function LineIcon(props: { tone: StatusTone; class: string }) {
  return () => props.tone === "busy"
    ? <Spinner class={props.class} />
    : <Icon name={STATUS_ICON[props.tone]} class={props.class} />;
}

export function SpaceStatusLines(props: SpaceStatusLinesProps) {
  const catalog = select(useConfigStore, (state) => state.providers);
  const facts = statusFacts(props);
  return () => {
    const all = statusLines(props, facts(), catalog());
    const lines = props.hideStopped ? all.filter((line) => line.tone !== "stopped") : all;
    if (lines.length === 0) return null;
    return (
      <View testID={props.testID} class={`flex-col gap-1.5 ${props.className ?? ""}`}>
        {lines.map((line, index) => {
          const id = props.testID && `${props.testID}-row-${index}`;
          const action = line.action;
          const row = (
            <View testID={id} class={`max-w-full flex-col items-start gap-1.5 ${props.centered ? "min-w-0 shrink" : ""}`}>
              <View class={`self-stretch flex-row items-start gap-1.5 ${TONE_CLASS[line.tone]}`}>
                <LineIcon tone={line.tone} class="mt-px size-3 shrink-0" />
                <Text class="min-w-0 shrink whitespace-normal break-words text-[12.5px] leading-[18px]">{line.text}</Text>
              </View>
              {action ? (
                <Button
                  testID={id && `${id}-action`}
                  variant="outline"
                  size="xs"
                  class="ms-[1.125rem] focus-visible:bg-btn-outline-bg-hover"
                  label={action.label}
                  onPress={() => {
                    props.onAction?.();
                    action.run();
                  }}
                />
              ) : null}
            </View>
          );
          return props.centered ? <View class="flex-row justify-center">{row}</View> : row;
        })}
      </View>
    );
  };
}

export function SpaceStatusMark(props: SpaceStatusMarkProps) {
  const catalog = select(useConfigStore, (state) => state.providers);
  const facts = statusFacts(props);
  return () => {
    const lines = statusLines(props, facts(), catalog());
    if (lines.length === 0) return null;
    const tone = lines.reduce<StatusTone>((top, line) => TONE_RANK[line.tone] > TONE_RANK[top] ? line.tone : top, "note");
    if (tone === "stopped") {
      return <Text testID={props.testID} class={`shrink-0 text-[12px] leading-[17px] text-muted-foreground ${props.className ?? ""}`}>{t("spaces.row.state.stopped")}</Text>;
    }
    return (
      <View testID={props.testID} role="image" accessibilityLabel={lines[0]?.text} class={`flex-row shrink-0 items-center ${TONE_CLASS[tone]} ${props.className ?? ""}`}>
        <LineIcon tone={tone} class="size-3" />
      </View>
    );
  };
}
