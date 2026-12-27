import { Text } from "nsh";
import type { JSX } from "nsh";

import { computeContextUsage, computeLastReplyCacheHit } from "@/components/chat/work-status/contextUsage";
import { prChecksTooltip } from "@/components/chat/work-status/prChecks";
import { resolvePrRowTarget } from "@/components/chat/work-status/prRowTarget";
import { sessionCostLevel } from "@/components/chat/work-status/sessionCostLevel";
import type { SessionCostLevel } from "@/components/chat/work-status/sessionCostLevel";
import { formatCost } from "@/components/chat/work-status/subagentCost";
import type { GitStatus } from "@/lib/api/types";
import type { Message } from "@/lib/opencode/model";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { formatChangeRequestReference } from "@/lib/source-control/providers/terminology";
import { panelContentDirectory } from "@/lib/spaces/space-creation-requests";
import type { PrVisualSummary } from "@/stores/useGitHubPrStatusStore";
import type { SessionCostSettings } from "@/stores/useSessionCostSettingsStore";
import { useUIStore } from "@/stores/useUIStore";

import { t, translate } from "../lib/i18n";
import { memo } from "../state/bind";
import { sameJson } from "../state/same-json";
import { DiffCount } from "./diff-count/diff-count";
import { PrChecksValue } from "./pr-checks-value";
import {
  WorkStatusCallout,
  WorkStatusMeter,
  WorkStatusNote,
  WorkStatusPill,
  WorkStatusRow,
  WorkStatusSection,
  WorkStatusValue,
} from "./work-status-primitives";
import { useReportWorkStatusPresence } from "./work-status-presence";
import { WorkStatusWarmingToggle } from "./work-status-warming-toggle";
import type { WorkStatusWarmingToggleProps } from "./work-status-warming-toggle";

type DraftSpaceTarget = Parameters<typeof panelContentDirectory>[0];

export type WorkStatusCostRollup = {
  totalCost: number | null;
  ownCost: number;
  subagentCost: number;
  subagentCount: number;
};

export type WorkStatusMobileActions = { openChanges: () => void };

export type WorkStatusPrimaryGroupProps = {
  sessionId: string | null;
  directory: string | null;
  goalRow: JSX.Element;
  showSession: boolean;
  showRepository: boolean;
  children: (sections: { session: JSX.Element; repository: JSX.Element }) => JSX.Element;
  draftSpace?: DraftSpaceTarget;
  gitDirectory?: string | null;
  gitStatus?: GitStatus | null;
  statusPending?: boolean;
  spaceName?: string | null;
  machineMark?: { name?: string | null } | null;
  projectLabel?: JSX.Element;
  prSummary?: PrVisualSummary | null;
  prDescriptor?: SourceControlProviderDescriptor;
  sessionMessages?: readonly Message[];
  contextLimit?: number | null;
  costRollup?: WorkStatusCostRollup;
  costSettings?: SessionCostSettings;
  usageTone?: (percent: number) => UsageTone;
  warming?: Pick<WorkStatusWarmingToggleProps, "enabled" | "warmUntil" | "warmingSupported" | "parentID" | "setSessionWarm">;
  isVSCode?: boolean;
  mobile?: WorkStatusMobileActions | null;
  openTrackerItem?: (url: string, directory: string) => void;
  leaveWorkStatus?: () => void;
  openExternalUrl?: (url: string) => void;
  testID?: string;
};

const NO_COST: WorkStatusCostRollup = { totalCost: null, ownCost: 0, subagentCost: 0, subagentCount: 0 };
const NO_MESSAGES: readonly Message[] = [];
const UNKNOWN_PERCENT = "—";

const COST_LEVEL_CLASS = {
  warn: "text-status-warning",
  critical: "text-status-error",
} satisfies Record<SessionCostLevel, string>;

type UsageTone = "safe" | "warn" | "critical";

const usageToneOf = (percent: number): UsageTone => (percent >= 80 ? "critical" : percent >= 50 ? "warn" : "safe");

const formatPercent = (percent: number): string => `${Math.min(percent, 999).toFixed(1)}%`;

const sumChanges = (status: GitStatus) => {
  const stats = status.diffStats;
  let additions = 0;
  let deletions = 0;
  if (stats) {
    for (const entry of [...Object.values(stats.staged ?? {}), ...Object.values(stats.working ?? {})]) {
      additions += entry?.insertions ?? 0;
      deletions += entry?.deletions ?? 0;
    }
  }
  return { files: status.files.length, additions, deletions, hasStats: Boolean(stats) };
};

export function WorkStatusPrimaryGroup(props: WorkStatusPrimaryGroupProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const isVSCode = () => props.isVSCode ?? false;
  const mobile = () => props.mobile ?? null;

  const repositoryDirectory = () => (props.sessionId ? props.directory : panelContentDirectory(props.draftSpace ?? null, props.directory));
  const gitDirectory = () => (props.gitDirectory === undefined ? repositoryDirectory() : props.gitDirectory);
  const gitStatus = () => props.gitStatus ?? null;
  const ahead = memo(() => gitStatus()?.ahead ?? 0);
  const behind = memo(() => gitStatus()?.behind ?? 0);
  const branch = memo(() => gitStatus()?.current?.trim() || null);

  const nestedRepoLabel = () => {
    const root = repositoryDirectory();
    const nested = gitDirectory();
    if (!root || !nested || nested === root) return null;
    const rootPrefix = `${root}/`;
    return nested.startsWith(rootPrefix) ? nested.slice(rootPrefix.length) : nested;
  };

  const machineName = () => {
    const mark = props.machineMark;
    return mark ? mark.name || t("sessions.sidebar.grouping.machineUnnamed") : null;
  };

  const prSummary = memo(() => props.prSummary ?? null, sameJson);
  const prUrl = () => prSummary()?.url ?? null;
  const prTerm = () => props.prDescriptor?.terminology.changeRequest ?? "pullRequest";
  const prReference = (number: number) =>
    props.prDescriptor ? formatChangeRequestReference(props.prDescriptor, number) : `#${number}`;

  const messages = () => props.sessionMessages ?? NO_MESSAGES;
  const contextUsage = memo(() => computeContextUsage(messages(), props.contextLimit ?? 0), sameJson);
  const lastReplyCacheHit = memo(() => computeLastReplyCacheHit(messages()), sameJson);

  const openSurface = (mode: "git" | "pr") => {
    const directory = props.directory;
    if (!directory) return;
    if (isVSCode()) {
      const url = prUrl();
      if (mode === "pr" && url) props.openExternalUrl?.(url);
      return;
    }
    const actions = mobile();
    if (actions) {
      if (mode === "git") actions.openChanges();
      else {
        const url = prUrl();
        if (url) {
          props.openTrackerItem?.(url, directory);
          props.leaveWorkStatus?.();
        }
      }
      return;
    }
    if (mode === "pr") useUIStore.getState().openContextPanelTab(directory, { mode: "pr" });
    else useUIStore.getState().openContextSurface(directory, mode);
  };

  const openPr = () =>
    resolvePrRowTarget({ directory: props.directory, prUrl: prUrl(), mobile: Boolean(mobile()), vscode: isVSCode() })
      ? () => openSurface("pr")
      : undefined;

  const openContext = () => {
    if (props.directory) useUIStore.getState().openContextOverview(props.directory);
  };

  const openChanges = () => {
    const directory = props.directory;
    if (!directory) return;
    const actions = mobile();
    if (actions) actions.openChanges();
    else useUIStore.getState().openContextPanelTab(directory, { mode: "diff", diffScope: "working" });
  };

  const changed = memo(() => {
    const status = gitStatus();
    if (props.statusPending || !status || status.files.length === 0) return null;
    return sumChanges(status);
  }, sameJson);

  const attentionLabel = () => {
    const status = gitStatus();
    const reason = status?.attentionReason
      ?? (status?.rebaseInProgress ? "rebase" : null)
      ?? (status?.mergeInProgress ? "merge" : null);
    return reason === "merge" ? t("chat.workStatus.attention.merge")
      : reason === "rebase" ? t("chat.workStatus.attention.rebase")
        : reason === "cherry-pick" ? t("chat.workStatus.attention.cherryPick")
          : reason === "revert" ? t("chat.workStatus.attention.revert")
            : reason === "bisect" ? t("chat.workStatus.attention.bisect")
              : null;
  };

  const usageState = memo(() => contextUsage()?.state ?? null);
  const usagePercent = () => {
    const usage = contextUsage();
    return usage?.state === "measured" ? usage.percent : null;
  };
  const meterColor = () => {
    const percent = usagePercent();
    const tone = percent === null ? null : (props.usageTone ?? usageToneOf)(Math.round(percent));
    return tone === "critical" ? "var(--status-error)" : tone === "warn" ? "var(--status-warning)" : "var(--muted-foreground)";
  };

  const rollup = () => props.costRollup ?? NO_COST;
  const cost = () => {
    const total = rollup().totalCost;
    return total !== null && total > 0 ? total : null;
  };
  const costLevel = () => {
    const value = cost();
    const settings = props.costSettings;
    return value !== null && settings?.sessionCostAlertsEnabled
      ? sessionCostLevel(value, { warn: settings.sessionCostWarnThreshold, critical: settings.sessionCostCriticalThreshold })
      : null;
  };
  const showCostBreakdown = () => cost() !== null && rollup().subagentCount > 0 && rollup().subagentCost > 0;

  const hasSession = () => props.showSession && (contextUsage() !== null || cost() !== null || Boolean(props.goalRow));
  const hasRepository = () =>
    props.showRepository && Boolean(props.spaceName || machineName() || branch() || changed() || prSummary() || attentionLabel());

  const sessionShown = memo(hasSession);
  const repositoryShown = memo(hasRepository);
  const hitShown = memo(() => lastReplyCacheHit() !== null);
  useReportWorkStatusPresence(() => "session-repository", () => sessionShown() || repositoryShown());

  const sessionSection = () => {
    if (!sessionShown()) return null;
    return (
      <WorkStatusSection testID={part("session")} title={t("chat.workStatus.section.session")} icon="chat-4">
        {usageState() !== null ? (
          <>
            <WorkStatusRow
              testID={part("context")}
              icon="donut-chart"
              onClick={props.directory && !mobile() && !isVSCode() ? openContext : undefined}
              ariaLabel={t("chat.workStatus.action.openContext")}
              label={t("chat.workStatus.context.label")}
              value={(
                <>
                  <WorkStatusWarmingToggle
                    testID={part("warming")}
                    sessionId={props.sessionId}
                    directory={props.directory}
                    enabled={props.warming?.enabled}
                    warmUntil={props.warming?.warmUntil}
                    warmingSupported={props.warming?.warmingSupported}
                    parentID={props.warming?.parentID}
                    setSessionWarm={props.warming?.setSessionWarm}
                  />
                  <WorkStatusValue direction="ltr">
                    <Text>
                      {usagePercent() !== null ? formatPercent(usagePercent() ?? 0) : UNKNOWN_PERCENT}
                      {cost() !== null ? " · " : ""}
                      {cost() !== null ? (
                        <Text class={costLevel() ? COST_LEVEL_CLASS[costLevel() ?? "warn"] : undefined}>{formatCost(cost() ?? 0)}</Text>
                      ) : ""}
                    </Text>
                  </WorkStatusValue>
                </>
              )}
            />
            <WorkStatusMeter percent={usagePercent() ?? 0} color={meterColor()} />
            {usageState() === "compacted" ? (
              <WorkStatusNote tooltip={t("contextUsage.compacted.description")}>{t("contextUsage.compacted.short")}</WorkStatusNote>
            ) : null}
            {showCostBreakdown() ? (
              <WorkStatusNote truncate>
                {t("chat.workStatus.cost.breakdown", {
                  session: formatCost(rollup().ownCost),
                  subagents: formatCost(rollup().subagentCost),
                })}
              </WorkStatusNote>
            ) : null}
          </>
        ) : null}
        {hitShown() ? (
          <WorkStatusRow
            testID={part("cache-hit")}
            icon="database-2"
            label={t("chat.workStatus.replyCacheHit")}
            tooltip={t("chat.workStatus.replyCacheHitDescription")}
            value={<WorkStatusValue>{`${(lastReplyCacheHit() ?? 0).toFixed(1)}%`}</WorkStatusValue>}
          />
        ) : null}
        {props.goalRow}
      </WorkStatusSection>
    );
  };

  const repositorySection = () => {
    if (!repositoryShown()) return null;
    const canOpenGit = () => Boolean(props.directory) && !isVSCode();
    return (
      <WorkStatusSection
        testID={part("repository")}
        title={t("chat.workStatus.section.project")}
        icon="folder"
        subject={props.projectLabel}
      >
        {attentionLabel() ? <WorkStatusCallout>{attentionLabel()}</WorkStatusCallout> : null}

        {props.spaceName ? (
          <WorkStatusRow testID={part("space")} icon="instance" label={props.spaceName} labelDir="auto" tooltip={t("sessions.sidebar.group.space")} />
        ) : null}
        {machineName() ? (
          <WorkStatusRow testID={part("machine")} icon="server" label={machineName()} labelDir="auto" tooltip={t("sessions.sidebar.group.machine")} />
        ) : null}

        {branch() ? (
          <WorkStatusRow
            testID={part("branch")}
            icon="git-branch"
            onClick={canOpenGit() ? () => openSurface("git") : undefined}
            ariaLabel={t("chat.workStatus.action.openGit")}
            label={branch()}
            labelDir="ltr"
            value={ahead() > 0 || behind() > 0 ? (
              <>
                {ahead() > 0 ? <WorkStatusValue tone="muted">{`↑${ahead()}`}</WorkStatusValue> : null}
                {behind() > 0 ? <WorkStatusValue tone="muted">{`↓${behind()}`}</WorkStatusValue> : null}
              </>
            ) : undefined}
          />
        ) : null}

        {nestedRepoLabel() ? (
          <WorkStatusRow
            testID={part("nested")}
            icon="folder"
            onClick={canOpenGit() ? () => openSurface("git") : undefined}
            ariaLabel={t("chat.workStatus.action.openGit")}
            label={nestedRepoLabel()}
            labelDir="ltr"
            muted
          />
        ) : null}

        {() => {
          const files = changed();
          return files ? (
            <WorkStatusRow
              testID={part("changes")}
              icon="file-edit"
              onClick={canOpenGit() ? openChanges : undefined}
              ariaLabel={t("chat.workStatus.action.openChanges")}
              label={files.files === 1
                ? t("chat.workStatus.git.changedFileSingle", { count: files.files })
                : t("chat.workStatus.git.changedFilePlural", { count: files.files })}
              value={files.hasStats && (files.additions > 0 || files.deletions > 0) ? (
                <DiffCount added={files.additions} removed={files.deletions} />
              ) : undefined}
            />
          ) : null;
        }}

        {() => {
          const pr = prSummary();
          return pr ? (
            <>
              <WorkStatusRow
                testID={part("pr")}
                icon="git-pull-request"
                onClick={openPr()}
                ariaLabel={translate(changeRequestCopy("chat.workStatus.action.openPr", prTerm()))}
                iconColor={`var(--pr-${pr.visualState})`}
                label={pr.title ?? translate(changeRequestCopy("chat.workStatus.pr.untitled", prTerm()))}
                labelDir={pr.title ? "auto" : undefined}
                value={(
                  <WorkStatusPill
                    color={`var(--pr-${pr.visualState})`}
                    background={`color-mix(in srgb, var(--pr-${pr.visualState}) 18%, transparent)`}
                  >
                    {pr.draft ? t("chat.workStatus.pr.draft") : prReference(pr.number)}
                  </WorkStatusPill>
                )}
              />
              {pr.checks && pr.checks.total > 0 ? (
                <WorkStatusRow
                  testID={part("checks")}
                  icon="checkbox-circle"
                  onClick={openPr()}
                  ariaLabel={translate(changeRequestCopy("chat.workStatus.action.openPr", prTerm()))}
                  label={t("chat.workStatus.pr.checks")}
                  muted
                  tooltip={prChecksTooltip(pr.checks, translate)}
                  value={<PrChecksValue checks={pr.checks} />}
                />
              ) : null}
            </>
          ) : null;
        }}
      </WorkStatusSection>
    );
  };

  return props.children({ session: sessionSection, repository: repositorySection });
}
