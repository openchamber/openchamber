import { batch, cleanup, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { openSubagentsPanel } from "@/components/chat/subagents/panel";
import { selectLoadedSkills } from "@/components/chat/work-status/loadedSkills";
import { formatTelemetryDuration, formatTelemetryTokens, formatThroughputRate, getLatestCompletedTurnStats, getPreviousCompletedTurnStats } from "@/components/chat/work-status/telemetry";
import { useLoadSessionTodos } from "@/components/chat/work-status/useLoadSessionTodos";
import { useSubagentCostRollup } from "@/components/chat/work-status/useSubagentCostRollup";
import type { SubagentCostRollup } from "@/components/chat/work-status/useSubagentCostRollup";
import { useSubagentRows } from "@/components/chat/work-status/useSubagentRows";
import { useSessionProjectLabel } from "@/components/session/useSessionProjectLabel";
import { usageRows, useUsageProviderGroups } from "@/components/usage/usageGroups";
import { useLimitResets } from "@/hooks/useLimitResets";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { traitsOf } from "@/lib/locations/traits";
import type { GitAPI } from "@/lib/api/types";
import type { Message, Part, Session } from "@/lib/opencode/model";
import { opencodeClient } from "@/lib/opencode/client";
import { compactQuotaValueLabel, formatQuotaResetLabel, formatQuotaResetRelative, formatQuotaResetShort, formatQuotaWindowValueLabel, isExtensionQuotaProviderId } from "@/lib/quota";
import { findAnsweringModelKey, findSessionModelKey, resolveContextLimits } from "@/lib/routing/contextWindowLimits";
import { getSessionGoal } from "@/lib/sessionGoalMetadata";
import { fetchSessionKnowledgeSummary } from "@/lib/sessionKnowledgeApi";
import type { SessionKnowledgeSummary } from "@/lib/sessionKnowledgeApi";
import { selectSettingsTarget, settingsTarget } from "@/lib/settings/machine-target";
import { useConfigStore } from "@/stores/useConfigStore";
import { useAgentMemoryStore } from "@/stores/useAgentMemoryStore";
import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";
import { useGitStore } from "@/stores/useGitStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSession } from "@/sync/sync-context";
import { useProjectContextStore } from "@/stores/useProjectContextStore";
import { useMcpStore } from "@/stores/useMcpStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useQuotaAutoRefresh, useQuotaDropdownProviderIds, useQuotaProviders, useQuotaScope, useQuotaStore } from "@/stores/useQuotaStore";
import type { QuotaMachine } from "@/stores/useQuotaStore";
import { selectSessionCostSettings, useSessionCostSettingsStore } from "@/stores/useSessionCostSettingsStore";
import { useSessionTodos } from "@/stores/useSessionTodosStore";
import { useSessionWarmingStore } from "@/stores/useSessionWarmingStore";
import { selectAvailableSkillsForDirectory, useSkillsStore } from "@/stores/useSkillsStore";
import { useUIStore } from "@/stores/useUIStore";

import { memo, select, snapshot, track } from "../../state/bind";
import { sameJson } from "../../state/same-json";
import { useHook } from "../../state/hooks/use-hook";
import { getRuntimeKey } from "../../state/runtime-switch";
import { KEPT_READS } from "../../stores/row-snapshot";
import { hasContextSources } from "../../ui/work-status-context-section";
import type { WorkStatusSectionListProps } from "../../ui/work-status-section-list";
import type { WorkStatusUsage } from "../../ui/work-status-usage-section";
import { isSessionBeingCreated } from "../composer/first-sends";
import { clearSessionGoal, setSessionGoal, setSessionGoalStatus } from "../goals/goal-actions";
import { observeGoalObjective } from "../goals/goal-objective";
import { observeGoalCheckAvailable } from "../goals/goal-state";
import { heldFigures } from "./held-figures";
import { forgetHistoryWindow, readHistoryWindow, readOpeningPage, sessionStamp } from "./history-window";
import { readSessionOnce } from "./shared-reads";
import { createWorkStatusImageGallery } from "./work-status-images";
import { createWorkStatusLinks } from "./work-status-links";
import { createWorkStatusPlans } from "./work-status-plans";
import { createWorkStatusRepository } from "./work-status-repository";
import { createWorkStatusWorkflows } from "./work-status-workflows";
import { ChildOpensHere, openChildSession as openChild } from "../surfaces/open-child";

export type WorkStatusSectionInputs = NonNullable<WorkStatusSectionListProps["sections"]>;
export type SessionRecord = { info: Message; parts: Part[] };

export type WorkStatusSources = {
  messages: (sessionId: string, directory: string | null) => Promise<readonly SessionRecord[]>;
  opening?: (sessionId: string, directory: string | null) => Promise<readonly SessionRecord[] | null>;
  session: (sessionId: string, directory: string | null) => Promise<Pick<Session, "cost">>;
  knowledge: (directory: string | null, sessionId: string | null) => Promise<SessionKnowledgeSummary>;
  git: (runtimeGit: GitAPI | undefined) => GitAPI | undefined;
};

export const NATIVE_WORK_STATUS_SOURCES: WorkStatusSources = {
  messages: async (sessionId, directory) => (await readHistoryWindow(sessionId, directory)).items,
  opening: async (sessionId, directory) => (await readOpeningPage(sessionId, directory))?.items ?? null,
  session: async (sessionId, directory) => (await readSessionOnce(sessionId, directory)).session,
  knowledge: fetchSessionKnowledgeSummary,
  git: (runtimeGit) => runtimeGit,
};

export type WorkStatusSectionScope = {
  sessionId: Accessor<string | null>;
  directory: Accessor<string | null>;
  visible: Accessor<boolean>;
  usageVisible?: Accessor<boolean>;
  working: Accessor<boolean>;
  repositoryEnabled?: Accessor<boolean>;
  historyLoaded?: Accessor<boolean>;
};

type KeptFigures = { records: readonly SessionRecord[]; midTurn: boolean; end: number | null; cost: number | null; knowledge: SessionKnowledgeSummary; stamp: string | null; runtimeKey: string };
const keptFigures = new WeakMap<WorkStatusSources, Map<string, KeptFigures>>();
const keptFiguresOf = (sources: WorkStatusSources) => {
  const kept = keptFigures.get(sources) ?? new Map<string, KeptFigures>();
  keptFigures.set(sources, kept);
  return kept;
};

const OWN_END_MS = 2000;
const EMPTY_KNOWLEDGE: SessionKnowledgeSummary = { notes: [], plans: [], memory: { global: 0, project: 0 } };
const QUOTA_FORMAT = {
  compactQuotaValueLabel,
  formatQuotaWindowValueLabel,
  formatQuotaResetShort,
  formatQuotaResetRelative,
  formatQuotaResetLabel,
  isExtensionQuotaProviderId,
  usageRows,
};

const openProviderAccounts = (integrationId: string | undefined, machine: QuotaMachine) => {
  if (settingsTarget("opencode").machine !== machine) selectSettingsTarget("opencode", machine, null);
  const ui = useUIStore.getState();
  ui.setSettingsProvidersOpenRequested(integrationId ?? null);
  ui.openSettingsAt("providers", integrationId ? "providers.auth" : null);
};

const byCreated = (left: SessionRecord, right: SessionRecord) => (left.info.time?.created ?? 0) - (right.info.time?.created ?? 0);

export function shownCost(rollup: SubagentCostRollup, sessionHeld: boolean, ownCost: number | null): Omit<SubagentCostRollup, "perChildCost"> {
  return sessionHeld ? rollup : { totalCost: ownCost, ownCost: ownCost ?? 0, subagentCost: 0, subagentCount: 0 };
}

function createMissedEnd(scope: WorkStatusSectionScope): Accessor<number | null> {
  const lastEnd = select(useGlobalSessionsStore, (state) => {
    const row = state.entityById.get(scope.sessionId() ?? "");
    return row ? row.time.idle ?? null : undefined;
  });
  const missed = signal<number | null>(null);
  let seen: { sessionId: string | null; end: number | null | undefined } | null = null;
  let endAtStart: number | null | undefined | false = false;
  let ownEndUntil = 0;
  effect(() => {
    const sessionId = scope.sessionId();
    const working = scope.working();
    const end = lastEnd();
    const before = seen;
    seen = { sessionId, end };
    if (before?.sessionId !== sessionId) {
      ownEndUntil = 0;
      endAtStart = working ? end : false;
      return;
    }
    if (working) {
      if (endAtStart === false) endAtStart = before.end;
      return;
    }
    if (endAtStart !== false) {
      ownEndUntil = endAtStart === end ? performance.now() + OWN_END_MS : 0;
      endAtStart = false;
      return;
    }
    if (before.end === undefined || before.end === end) return;
    const own = performance.now() < ownEndUntil;
    ownEndUntil = 0;
    if (!own) untracked(() => missed.set(end ?? null));
  });
  return missed;
}

export function createWorkStatusSections(scope: WorkStatusSectionScope, sources: WorkStatusSources = NATIVE_WORK_STATUS_SOURCES) {
  const records = signal<readonly SessionRecord[]>([]);
  const midTurn = signal(false);
  const sessionCost = signal<number | null>(null);
  const knowledge = signal<SessionKnowledgeSummary>(EMPTY_KNOWLEDGE);

  const { held, settle } = heldFigures(() => {
    const sessionId = scope.sessionId();
    return scope.working() || !sessionId || isSessionBeingCreated(sessionId) ? null : sessionId;
  });

  const recent = keptFiguresOf(sources);
  const keep = (sessionId: string) => {
    recent.delete(sessionId);
    recent.set(sessionId, untracked(() => ({ records: records(), midTurn: midTurn(), end: recordsEnd, cost: sessionCost(), knowledge: knowledge(), stamp: readStamp, runtimeKey: shownRuntime })));
    for (const id of recent.keys()) if (recent.size > KEPT_READS) recent.delete(id);
  };
  let shownSession: string | null = null;
  let shownRuntime = untracked(getRuntimeKey);
  let readSession: string | null = null;
  let readStamp: string | null = null;
  let recordsEnd: number | null = null;
  let workedSession: string | null = null;
  const lastEnd = select(useGlobalSessionsStore, (state) => state.entityById.get(scope.sessionId() ?? "")?.time.idle ?? null);
  const missedEnd = createMissedEnd(scope);
  let readEnd = untracked(missedEnd);
  let caughtUp = false;
  let messagesFailed = false;
  const readAgain = signal(0);
  const take = (items: readonly SessionRecord[], end: number | null, whileWorking: boolean) => {
    recordsEnd = end;
    caughtUp = !whileWorking;
    batch(() => {
      midTurn.set(whileWorking);
      records.set([...items].sort(byCreated));
    });
  };
  effect(() => {
    const sessionId = scope.sessionId();
    const directory = scope.directory();
    const working = scope.working();
    const end = missedEnd();
    void readAgain();
    messagesFailed = false;
    if (sessionId !== shownSession) {
      if (shownSession && readSession === shownSession) keep(shownSession);
      shownSession = sessionId;
      shownRuntime = getRuntimeKey();
      readSession = null;
      readStamp = null;
      recordsEnd = null;
      caughtUp = false;
      const held = sessionId ? recent.get(sessionId) : undefined;
      const kept = held?.runtimeKey === shownRuntime ? held : undefined;
      if (kept) {
        readSession = sessionId;
        readStamp = kept.stamp;
        recordsEnd = kept.end;
      }
      untracked(() => batch(() => {
        records.set(kept?.records ?? []);
        midTurn.set(kept?.midTurn ?? false);
        sessionCost.set(kept?.cost ?? (sessionId ? useGlobalSessionsStore.getState().entityById.get(sessionId)?.cost : null) ?? null);
        knowledge.set(kept?.knowledge ?? EMPTY_KNOWLEDGE);
        settle(kept ? sessionId : null);
      }));
    }
    if (working) workedSession = sessionId;
    if (!sessionId || isSessionBeingCreated(sessionId)) return;
    if (working) {
      const turnEnd = lastEnd();
      if (readSession === sessionId && recordsEnd === turnEnd) return;
      if (readSession === sessionId) forgetHistoryWindow(sessionId, directory);
      let left = false;
      const show = (items: readonly SessionRecord[]) => {
        if (left) return;
        readSession = sessionId;
        readStamp = null;
        take(items, turnEnd, true);
      };
      void sources.messages(sessionId, directory).then(show)
        .catch((error) => {
          if (!left) messagesFailed = true;
          console.warn("[work-status] failed to read the messages of a running turn", error);
        });
      return () => { left = true; };
    }
    const worked = workedSession === sessionId || end !== readEnd;
    readEnd = end;
    if (worked) forgetHistoryWindow(sessionId, directory);
    workedSession = null;
    const stamp = untracked(() => sessionStamp(sessionId));
    if (!worked && stamp !== null && readStamp === stamp) return;
    caughtUp = false;
    let cancelled = false;
    let messagesRead = false;
    let costRead = false;
    const readMessages = sources.messages(sessionId, directory)
      .then((items) => {
        if (cancelled) return;
        readSession = sessionId;
        take(items, untracked(lastEnd), false);
        messagesRead = true;
        if (untracked(sessionCost) !== null) settle(sessionId);
      })
      .catch((error) => {
        if (!cancelled) messagesFailed = true;
        console.warn("[work-status] failed to read session messages", error);
      });
    void sources.opening?.(sessionId, directory).then((items) => {
      if (cancelled || messagesRead || !items || readSession === sessionId) return;
      if (!getLatestCompletedTurnStats([...items].sort(byCreated))) return;
      take(items, untracked(lastEnd), false);
      if (untracked(sessionCost) !== null) settle(sessionId);
    }).catch(() => undefined);
    const readCost = sources.session(sessionId, directory)
      .then((session) => {
        if (cancelled) return;
        sessionCost.set(session.cost ?? null);
        costRead = true;
      })
      .catch((error) => console.warn("[work-status] failed to read the session", error));
    void Promise.all([readMessages, readCost]).then(() => {
      if (cancelled) return;
      readStamp = messagesRead && costRead ? stamp : null;
      settle(sessionId);
    });
    return () => { cancelled = true; };
  });

  effect(() => {
    if (scope.historyLoaded?.() && messagesFailed) untracked(() => readAgain.set(readAgain() + 1));
  });

  effect(() => {
    const turnEnd = lastEnd();
    if (!scope.working()) {
      if (caughtUp) recordsEnd = turnEnd;
      return;
    }
    const prompts = records().filter((record) => record.info.role === "user");
    const prompt = prompts.at(-1)?.info.time?.created;
    if (prompt === undefined) return;
    if (turnEnd !== null) midTurn.set(prompt > turnEnd);
    else if (prompts.length === 1) midTurn.set(true);
  });

  cleanup(() => {
    if (shownSession && readSession === shownSession) keep(shownSession);
  });

  const liveSession = useHook(() => useSession(scope.sessionId(), scope.directory() ?? undefined));
  const linkedSession = memo(() => liveSession() ?? track(useGlobalSessionsStore).entityById.get(scope.sessionId() ?? ""));
  const pinsKey = memo(() => JSON.stringify(linkedSession()?.metadata?.openchamber ?? null));
  const projectContext = select(useProjectContextStore, (state) => state.entries);
  const projectMemory = select(useAgentMemoryStore, (state) => state.project);
  const globalMemory = select(useAgentMemoryStore, (state) => state.global);
  let known: { sessionId: string | null; directory: string | null } | null = null;
  effect(() => {
    const sessionId = scope.sessionId();
    const directory = scope.directory();
    void [pinsKey(), projectContext(), projectMemory(), globalMemory()];
    const moved = known?.sessionId !== sessionId || known.directory !== directory;
    if (moved && (!sessionId || known?.sessionId === sessionId)) knowledge.set(EMPTY_KNOWLEDGE);
    known = { sessionId, directory };
    if (!scope.visible()) return;
    let cancelled = false;
    void sources.knowledge(directory, sessionId)
      .then((summary) => { if (!cancelled && !sameJson(untracked(knowledge), summary)) knowledge.set(summary); })
      .catch((error) => console.warn("[work-status] failed to read session knowledge", error));
    return () => { cancelled = true; };
  });

  const repository = createWorkStatusRepository(scope, sources.git);
  const costRollup = useHook(() => useSubagentCostRollup(scope.sessionId()));
  const sessionHeld = useHook(() => {
    const id = scope.sessionId() ?? "";
    const inDirectory = Boolean(useSession(id));
    return useGlobalSessionsStore((state) => state.entityById.has(id)) || inDirectory;
  });
  const subagentRows = useHook(() => useSubagentRows(scope.sessionId(), scope.directory()));
  const opensHere = ChildOpensHere();
  const openChildSession = (childId: string, label: string, childDirectory?: string) => {
    if (opensHere) opensHere(childId);
    else openChild(scope.directory(), childId, label, childDirectory);
  };
  const todos = useHook(() => {
    useLoadSessionTodos(scope.sessionId(), scope.directory(), scope.visible());
    return useSessionTodos(scope.sessionId());
  });
  const usageVisible = scope.usageVisible ?? scope.visible;
  const usage = useHook((): WorkStatusUsage => {
    const machine: QuotaMachine = nodeIdOfLocation(scope.directory());
    const groups = useUsageProviderGroups(machine);
    const loadedRuntimeKey = useQuotaScope(machine, (state) => state.loadedRuntimeKey);
    const usageExpanded = useUIStore((state) => state.workStatusExpandedSections.usage);
    const limitResets = useLimitResets(machine, groups.map((group) => group.providerId), usageVisible() && usageExpanded === true);
    useQuotaAutoRefresh(usageVisible() && (groups.length > 0 || loadedRuntimeKey === null), false, machine);
    return {
      machine,
      groups,
      displayMode: useQuotaStore((state) => state.displayMode),
      resetDisplay: useQuotaStore((state) => state.resetDisplay),
      selectedModels: useQuotaStore((state) => state.selectedModels),
      isLoading: useQuotaScope(machine, (state) => state.isLoading),
      loadedRuntimeKey,
      stale: useQuotaScope(machine, (state) => state.unavailable !== null),
      dropdownProviderIds: useQuotaDropdownProviderIds(machine),
      fetchQuotas: useQuotaStore((state) => state.fetchQuotas),
      isVSCode: false,
      hasSeveralReadableAccounts: false,
      accounts: null,
      refreshAccounts: () => undefined,
      limitResets,
      quotaProviders: useQuotaProviders(machine),
      enterpriseLocked: useEnterpriseMode(),
      openProviderAccounts: (integrationId) => openProviderAccounts(integrationId, machine),
      format: QUOTA_FORMAT,
    };
  });

  const providers = select(useConfigStore, (state) => state.providers);
  const currentModelLimit = select(useConfigStore, (state) => state.getCurrentModel()?.limit);
  const sessionRecord = memo(() => {
    const id = scope.sessionId();
    return id ? track(useGlobalSessionsStore).entityById.get(id) : undefined;
  });
  const workflows = createWorkStatusWorkflows(scope.sessionId, openChildSession);
  const links = createWorkStatusLinks({ sessionId: scope.sessionId, directory: scope.directory, session: linkedSession, visible: scope.visible });
  const plans = createWorkStatusPlans({ sessionId: scope.sessionId, directory: scope.directory, visible: scope.visible, knowledge });
  const goalEnabled = select(useUIStore, (state) => state.sessionGoalEnabled);
  const goalMetadata = memo(() => sessionRecord()?.metadata);
  const goal = memo(() => getSessionGoal({ metadata: goalMetadata() }));
  const goalVisible = () => scope.visible() && goalEnabled();
  const objectiveContent = observeGoalObjective(scope.sessionId, () => goalVisible() ? goal() : null);
  const goalCheckAvailable = observeGoalCheckAvailable(scope.directory, goalVisible);
  const goalSection = {
    get sessionGoal() {
      return { enabled: goalEnabled(), goal: goal() };
    },
    get objectiveContent() {
      return objectiveContent();
    },
    get goalCheckAvailable() {
      return goalCheckAvailable();
    },
    onSetGoalStatus: setSessionGoalStatus,
    setSessionGoal,
    clearSessionGoal,
  };
  const costSettings = select(useSessionCostSettingsStore, selectSessionCostSettings);
  const warmingEnabled = select(useSessionWarmingStore, (state) => state.enabled);
  const warmUntil = select(useSessionWarmingStore, (state) => state.sessions[scope.sessionId() ?? ""]);
  const warming = {
    get enabled() { return warmingEnabled(); },
    get warmUntil() { return warmUntil(); },
    get warmingSupported() { return traitsOf(scope.directory()).warming; },
    get parentID() { return linkedSession()?.parentID; },
    setSessionWarm: (sessionId: string, directory: string, warm: boolean) => snapshot(useSessionWarmingStore).setSessionWarm(sessionId, directory, warm),
  };
  const skillCount = memo(() => {
    track(useProjectsStore);
    return selectAvailableSkillsForDirectory(track(useSkillsStore)).length;
  });
  const mcpCount = memo(() => Object.values(track(useMcpStore).getStatusForDirectory(scope.directory()) ?? {})
    .filter((entry) => entry?.status.status === "connected").length);
  const connected = select(useConfigStore, (state) => state.isConnected);
  effect(() => {
    const directory = scope.directory();
    void connected();
    untracked(() => {
      const load = useSkillsStore.getState().loadSkills;
      void load().catch(() => undefined);
      if (directory) void load(directory).catch(() => undefined);
    });
  });

  const turnStats = memo(() => (midTurn() ? getPreviousCompletedTurnStats(records()) : getLatestCompletedTurnStats(records())));

  const messages = memo(() => records().map((record) => record.info));
  const contextLimit = memo(() => resolveContextLimits({
    answeringModelKey: findAnsweringModelKey(messages()),
    sessionModelKey: findSessionModelKey(sessionRecord()),
    fallbackLimit: currentModelLimit(),
    providers: providers(),
  }).context);
  const cost = memo(() => shownCost(costRollup(), sessionHeld(), sessionCost()), sameJson);
  const loadedSkills = memo(() => {
    const partsById: Record<string, Part[] | undefined> = {};
    for (const record of records()) partsById[record.info.id] = record.parts;
    return selectLoadedSkills(messages(), partsById);
  }, sameJson);
  const usageSection = memo(() => usage(), sameJson);
  const telemetry = memo(() => ({
    stats: turnStats(),
    idle: !scope.working(),
    formatTelemetryDuration,
    formatTelemetryTokens,
    formatThroughputRate,
  }), sameJson);
  const context = memo(() => ({
    knowledge: knowledge(),
    loadedSkills: loadedSkills(),
    skillCount: skillCount(),
    mcpCount: mcpCount(),
  }), sameJson);
  const shownMessages = held(messages);
  const shownLimit = held(contextLimit);
  const shownTotal = held(cost);
  const shownTelemetry = held(telemetry);
  const shownContext = held(context);
  const shownKnowledge = memo(() => plans.shownKnowledge(shownContext().knowledge), sameJson);
  const contextSources = memo(() => ({ ...shownContext(), knowledge: shownKnowledge(), ...links(), ...plans.inputs() }));
  const images = createWorkStatusImageGallery({
    sessionId: scope.sessionId,
    directory: scope.directory,
    visible: scope.visible,
    hasSources: memo(() => hasContextSources(contextSources())),
    revert: memo(() => liveSession()?.revert?.messageID),
  });
  const sections: WorkStatusSectionInputs = {
    primary: {
      get draftSpace() { return repository.draftSpace; },
      get gitDirectory() { return repository.gitDirectory; },
      get gitStatus() { return repository.gitStatus; },
      get statusPending() { return repository.statusPending; },
      get spaceName() { return repository.spaceName; },
      get machineMark() { return repository.machineMark; },
      get projectLabel() { return repository.projectLabel; },
      get prSummary() { return repository.prSummary; },
      get prDescriptor() { return repository.prDescriptor; },
      get openTrackerItem() { return repository.openTrackerItem; },
      get sessionMessages() { return shownMessages(); },
      get contextLimit() { return shownLimit(); },
      get costRollup() { return shownTotal(); },
      get costSettings() { return costSettings(); },
      warming,
    },
    get usage() { return { usage: usageSection() }; },
    goal: goalSection,
    get telemetry() { return shownTelemetry(); },
    get tasks() { return { todos: todos() }; },
    get subagents() { return { rows: subagentRows(), openSubagentsPanel, openChildSession }; },
    get workflows() { return workflows(); },
    get context() { return { ...contextSources(), images: images() }; },
  };
  return Object.assign(() => sections, { messages, contextLimit, cost });
}
