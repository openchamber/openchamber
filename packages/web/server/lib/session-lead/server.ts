import { z } from 'zod';
import { asNonEmptyString } from '../shared/guards.js';
import { readSessionModel } from '../session-warming/runtime.js';
import { createLeadActions } from './actions.js';
import { createChatReplies, type ChatReplyEvent, type QueuedMessages } from './chat-replies.js';
import { createPublications } from './publication.js';
import { createPublishReminder } from './publish-reminder.js';
import { leadBriefEntry } from './brief-entry.js';
import { createLeadBriefStore } from './brief-store.js';
import { createLeadHandover } from './handover.js';
import { createOpenCodeClient } from '../openchamber-sessions/opencode-client.js';
import { dropInheritedReportRule, inheritedFromParentPatch } from '../openchamber-sessions/fork-inheritance.js';
import { readLead } from './metadata.js';
import { summaryFacts, userLanguage } from './summary.js';
import { createDirections } from './directions.js';
import { createRoster } from './roster.js';
import { createReviewSessions, reviewCallback } from './review-session.js';
import { reviewRecords } from './review.js';
import { createSessionActivityProbe } from '../opencode/session-activity.js';
import type { IndexedSession, SessionIndexChange } from '../session-index/index.js';
import { createSessionLeadRuntime } from './runtime.js';
import { createLeadJournal, replySchema } from './journal.js';
import { createLeadOverview, type OverviewLocale, type OverviewSources } from './overview.js';
import type { generateSmallModelText } from '../small-model/index.js';
import { createStrategy } from './strategy.js';
import { DEFAULT_LANGUAGE, resolveLanguage, type Language } from '../walkthrough/languages.js';
import { createLeadTeam, type TeamSources } from './team.js';
import { createTeamStatus, type TeamStatusSources } from './team-status.js';
import { createWorkBoard, type BoardSources } from '../work-board/board.js';
import { createUserBoard } from '../work-board/user-board.js';
import { observedTeam, ownSessionsSchema } from '../work-board/observe.js';
import type { TranslatedEvent } from '../event-stream/translate-v2.js';
import type { DispatchResultMessage } from '../dispatch-results/message.js';
import type { GlobalStreamStatus } from '../event-stream/global-hub.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import { isSessionNotFound, type SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { LeadActionDependencies } from './actions.js';
import type { createLeadHandover as LeadHandoverFactory } from './handover.js';
import type { SessionLeadRuntimeOptions } from './runtime.js';
import type { createOpenChamberControlService } from '../openchamber-control/service.js';

const savedRecap = z.object({ generated: z.number().int().nonnegative(), summary: z.string().min(1) });
const childrenSchema = z.object({
  sessions: z.array(z.object({ id: z.string(), title: z.string().optional(), status: z.object({ type: z.string() }).optional() })),
});

interface WorkflowApprovalSettings {
  agentWorkflowAutoApprove?: unknown;
  agentWorkflowAutoApproveLeads?: unknown;
}

interface SessionLeadServerOptions extends OverviewSources, TeamSources, TeamStatusSources, Partial<Pick<BoardSources, 'readSquads' | 'readRuns'>>, Pick<SessionLeadRuntimeOptions, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders' | 'isSessionWarm' | 'quiet' | 'listLeads' | 'readArchiveOverlay' | 'runInArchiveQueue'> {
  entries: (owner: string) => Iterable<IndexedSession>;
  hide: (id: string) => void;
  complete: () => boolean;
  broadcast?: (event: ChatReplyEvent | { type: 'openchamber:lead-overview-changed' | 'openchamber:lead-brief-changed'; properties: { sessionId: string } }, route?: { directory: string }) => void;
  notifyReply?: (owner: string, id: string, text: string) => void;
  recoveredReply?: (owner: string, directory: string) => void;
  queuedMessages?: QueuedMessages;
  dataDir: string;
  readSessionMetadata: (sessionId: string, options: { directory: string }) => Promise<SessionMetadata | null | undefined>;
  updateMetadata: LeadActionDependencies['updateMetadata'];
  hasAvailableIcon: LeadActionDependencies['hasAvailableIcon'];
  readPool: LeadActionDependencies['readPool'];
  resolveSessionDirectory: (sessionId: string) => Promise<string | null>;
  syncBriefEntry: (sessionId: string, directory: string, decisions?: string) => Promise<boolean>;
  onTeamRulesChanged?: (sessionId: string) => void | Promise<void>;
  executeControl: ReturnType<typeof createOpenChamberControlService>['execute'];
  readWorkflowSettings: () => Promise<WorkflowApprovalSettings | null>;
  readInstanceSettings: () => Promise<{ leadsAutoCompact?: unknown }>;
  readOverviewLocale?: () => Promise<OverviewLocale | undefined>;
  generateOverview?: typeof generateSmallModelText;
  createError: LeadActionDependencies['createError'];
  registerResult: Parameters<typeof LeadHandoverFactory>[0]['registerResult'];
}

export const createSessionLeadServer = ({
  hide, readPool, readWaits, readPoolStatus, readSquads = () => ({ squads: [], closedTasks: 0, followUps: new Set() }), readRuns = async () => [], hasLeads = () => true,
  indexed, ready, isQuiet, listPools, readWatch, pendingRequests, broadcast, notifyReply, recoveredReply, queuedMessages, entries, complete, executing,
  dataDir,
  readSessionMetadata,
  updateMetadata,
  hasAvailableIcon,
  resolveSessionDirectory,
  syncBriefEntry,
  onTeamRulesChanged,
  executeControl,
  listLeads,
  readArchiveOverlay,
  runInArchiveQueue,
  readWorkflowSettings,
  readInstanceSettings,
  readOverviewLocale,
  generateOverview,
  createError,
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  isSessionWarm,
  quiet,
  registerResult,
}: SessionLeadServerOptions) => {
  if (!readOverviewLocale) console.warn('[session-lead] Overview locale reader is not configured; using English');
  const briefs = createLeadBriefStore({ dataDir });
  const openCode = (directory: string) => createOpenCodeClient({ baseUrl: String(buildOpenCodeUrl('/', '')).replace(/\/$/, ''), headers: getOpenCodeAuthHeaders(), directory });
  const journal = createLeadJournal(dataDir, createError);
  const overviewChanged = (sessionId: string) => broadcast?.({ type: 'openchamber:lead-overview-changed', properties: { sessionId } });
  const chatReplies = createChatReplies(journal, openCode, updateMetadata, overviewChanged, createError, broadcast, notifyReply, queuedMessages, recoveredReply);
  const publications = createPublications(journal, openCode, resolveSessionDirectory, updateMetadata,
    createPublishReminder({ client: openCode, readSessionMetadata, readArchiveOverlay }), overviewChanged, chatReplies.replay);
  const reviews = createReviewSessions({ buildOpenCodeUrl, getOpenCodeAuthHeaders, hide });
  const directions = createDirections({ journal, entries, complete, listPools, createError });
  const roster = createRoster(journal, overviewChanged, { member: directions.member, activity: directions.activity, reset: directions.reset });
  const eligible = (id: string) => indexed(id)?.leadDirectory != null;
  const isLead = async (id: string) => {
    if (eligible(id)) return true;
    if (await ready()) return eligible(id);
    try {
      return readLead(await readSessionMetadata(id, { directory: '' }), indexed(id)?.parentID) !== null;
    } catch (error) {
      if (isSessionNotFound(error)) return false;
      throw error;
    }
  };
  const steps = new Map<string, number>();
  const stepped = (key: string) => { steps.set(key, Date.now()); };
  const overviewLanguage = async (locale?: OverviewLocale): Promise<Language> => {
    let value = locale;
    if (value === undefined) {
      try {
        value = await readOverviewLocale?.();
      } catch {
        console.warn('[session-lead] Could not read the saved Overview locale; using English');
        return DEFAULT_LANGUAGE;
      }
    }
    const resolved = resolveLanguage(value);
    if (resolved.fallback) console.warn('[session-lead] Unrecognized Overview locale; using English');
    return resolved.language;
  };
  const saveRecap = async (sessionId: string, directory: string, signal: AbortSignal) => {
    let synced: number | undefined;
    await updateMetadata(sessionId, current => {
      const lead = readLead(current);
      if (signal.aborted || !lead || !eligible(sessionId)) return null;
      const row = savedRecap.safeParse(journal.database().get('SELECT generated,summary FROM lead_summaries WHERE owner=?', [sessionId])).data;
      if (!row || row.generated < lead.at) return null;
      synced = row.generated;
      if (lead.summary?.sessionId === sessionId && lead.summary.at === synced && lead.summary.text === row.summary) return null;
      return { openchamber: { lead: { summary: { sessionId, at: synced, text: row.summary } } } };
    }, directory);
    if (!signal.aborted && synced !== undefined) journal.database().run(
      'INSERT OR REPLACE INTO lead_recap_sync(owner,generated) SELECT owner,generated FROM lead_summaries WHERE owner=? AND generated=?', [sessionId, synced]);
  };
  const recoverRecaps = async (signal: AbortSignal, id?: string) => {
    const pending = journal.database().all(`SELECT s.owner FROM lead_summaries s LEFT JOIN lead_recap_sync r ON r.owner=s.owner
      WHERE s.generated IS NOT NULL AND s.summary<>'' AND r.generated IS NOT s.generated${id ? ' AND s.owner=?' : ''}`, id ? [id] : []);
    for (const row of pending) {
      if (signal.aborted) return;
      const owner = z.string().parse(row.owner);
      const directory = indexed(owner)?.leadDirectory;
      if (directory) await saveRecap(owner, directory, signal).catch(() => console.warn('[session-lead] Could not restore the team summary'));
    }
  };
  const overviewOptions: Parameters<typeof createLeadOverview>[0] = {
    journal, listPools, readWatch, eligible, saveRecap,
    readUserLanguage: (sessionID, directory, signal) => userLanguage(openCode(directory), sessionID, signal),
    readReply: async (sessionID, directory, messageID, signal) => chatReplies.get(sessionID, messageID) ?? openCode(directory).session.message.get(
      { sessionID, messageID }, { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) }),
    identity: (id) => {
      const entry = indexed(id);
      return entry ? JSON.stringify([entry.created, entry.leadDirectory]) : undefined;
    },
    clock: (id): { active: boolean; activeMs: number } => strategy.clock(id),
  };
  if (generateOverview) overviewOptions.generate = generateOverview;
  const overview = createLeadOverview(overviewOptions);
  const strategy = createStrategy({
    consult: reviews.run, activity: (owner): ReturnType<typeof team.activity> => team.activity(owner),
    checkpointMembers: roster.flush,
    journal, inputs: overview.inputs, brief: briefs.read, eligible: id => eligible(id) && !indexed(id)?.archived, changed: overviewChanged,
    selection: async (sessionID, signal) => {
      const directory = indexed(sessionID)?.leadDirectory;
      if (!directory) return null;
      const session = await openCode(directory).session.get({ sessionID }, { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) });
      const model = session.model;
      if (!model || session.time.archived || !readLead(session.metadata, session.parentID)) return null;
      const [current, rules] = await Promise.all([board.items(sessionID), briefs.readTeamRules(sessionID).catch(() => undefined)]);
      signal.throwIfAborted();
      const records = await reviewRecords(summaryFacts(session.metadata, current), rules,
        id => overviewOptions.readReply(sessionID, directory, id, signal));
      return { directory, model: `${model.providerID}/${model.id}`, variant: model.variant ?? undefined, records };
    },
    notify: async (sessionID, id, advice, reviewId, signal) => {
      const directory = indexed(sessionID)?.leadDirectory;
      if (!directory || indexed(sessionID)?.archived) throw new Error('Lead unavailable');
      await openCode(directory).session.synthetic({
      sessionID, id, delivery: 'queue', resume: true,
      metadata: { source: 'openchamber-strategy', reviewId },
      text: `Suggestions about the method. They are optional experiments, not instructions, approvals or obligations. Use one only if it helps the original goal. No report or reply is expected.\n${advice}`,
      }, { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) });
    },
  });
  const team = createLeadTeam({
    assignmentsChanged: directions.assigned,
    changedOverview: overviewChanged, stepped,
    probe: createSessionActivityProbe({ buildOpenCodeUrl, getOpenCodeAuthHeaders }),
    roster, executing, hasLeads,
    indexed, ready, isQuiet, journal, strategy, overview, leads: listLeads, pendingRequests,
    live: async () => Object.keys(await openCode('').session.active({ signal: AbortSignal.timeout(10_000) })),
  });
  const files = briefs.observe(async (sessionId, rules) => {
    const directory = await resolveSessionDirectory(sessionId);
    if (directory === null || !readLead(await readSessionMetadata(sessionId, { directory }))) return;
    if (rules) return onTeamRulesChanged?.(sessionId);
    broadcast?.({ type: 'openchamber:lead-brief-changed', properties: { sessionId } });
    const direction = await briefs.read(sessionId);
    if (direction?.trim()) safely(() => {
      journal.rememberObjective(sessionId, direction);
      strategy.check(sessionId);
    });
    await syncBriefEntry(sessionId, directory);
  });
  const startFileWatch = () => files.start().catch(error => console.warn('[session-lead] File watch unavailable:', error.message));
  void startFileWatch();
  const safely = (operation: () => void) => {
    try { operation(); } catch { console.warn('[session-lead] Could not update lead history'); }
  };

  const runtime = createSessionLeadRuntime({
    briefs,
    readSessionMetadata,
    buildOpenCodeUrl,
    getOpenCodeAuthHeaders,
    readModel: (sessionId, directory) => readSessionModel({ fetchImpl: fetch, buildOpenCodeUrl, getOpenCodeAuthHeaders }, sessionId, directory),
    readSettings: readInstanceSettings,
    isSessionWarm,
    quiet,
    listChildren: async (sessionId) => childrenSchema.parse(await executeControl('session.list', { mine: true }, undefined, { contextSessionId: sessionId })).sessions,
    listLeads,
    readArchiveOverlay,
    inboxEmpty: async (sessionID, directory, signal) => (await openCode(directory).session.inbox.list({ sessionID }, { signal })).length === 0,
    runInArchiveQueue,
    clearInherited: async (sessionId, parentId, directory) => {
      const parent = await readSessionMetadata(parentId, { directory });
      const [cleared] = await Promise.all([
        updateMetadata(sessionId, inheritedFromParentPatch(parent), directory),
        dropInheritedReportRule(openCode(directory), sessionId),
      ]);
      return cleared;
    },
  });

  const handover = createLeadHandover({
    resolveSessionDirectory,
    readSessionMetadata,
    updateMetadata,
    openCode,
    isBusy: runtime.isBusy,
    registerResult,
    createError,
  });

  const answerMetadata = z.object({ openchamberLeadAnswer: replySchema });
  const queued = z.object({ type: z.literal('synthetic'), payload: z.object({ metadata: answerMetadata }) });
  const delivered = z.object({ type: z.literal('synthetic'), id: z.string(), metadata: answerMetadata });
  const answerAdmitted = async (sessionID: string, directory: string, messageID: string, stop?: AbortSignal) => {
    const client = openCode(directory);
    const timeout = AbortSignal.timeout(10_000);
    const signal = stop ? AbortSignal.any([stop, timeout]) : timeout;
    const inbox = await client.session.inbox.list({ sessionID }, { signal });
    signal.throwIfAborted();
    const item = inbox.find((entry) => entry.id === messageID);
    if (item) {
      const reply = queued.safeParse(item).data?.payload.metadata.openchamberLeadAnswer;
      return !!reply && journal.matches(sessionID, messageID, reply);
    }
    try {
      const message = delivered.safeParse(await client.session.message.get({ sessionID, messageID }, { signal })).data;
      signal.throwIfAborted();
      return message?.id === messageID && journal.matches(sessionID, messageID, message.metadata.openchamberLeadAnswer);
    } catch (error) {
      if (z.object({ _tag: z.literal('MessageNotFoundError') }).safeParse(error).success) return false;
      throw error;
    }
  };
  let recovery: AbortController | undefined;
  const waitingForIndex = new Set<string>();
  const publishReady = () => {
    for (const id of waitingForIndex) overviewChanged(id);
    if (complete() && roster.hasSnapshot()) waitingForIndex.clear();
  };
  let activityRetry: ReturnType<typeof setTimeout> | undefined;
  let dormant = false;
  const recoverActivity = async (signal: AbortSignal, delay = 1000) => {
    clearTimeout(activityRetry);
    dormant = !hasLeads();
    if (dormant) return;
    try {
      await team.recover();
      if (!signal.aborted && complete()) void recoverRecaps(signal).catch(() => console.warn('[session-lead] Could not read saved team summaries'));
      if (!signal.aborted) strategy.recover();
      if (!signal.aborted && roster.hasSnapshot()) publishReady();
    } catch {
      if (signal.aborted || !complete()) return;
      activityRetry = setTimeout(() => void recoverActivity(signal, Math.min(30_000, 2 * delay)), delay);
      activityRetry.unref?.();
    }
  };
  const recoverAnswers = async (signal: AbortSignal) => {
    for (const { owner, id } of journal.pending()) {
      if (signal.aborted) return;
      try {
        const directory = await resolveSessionDirectory(owner);
        if (directory && !signal.aborted && await answerAdmitted(owner, directory, id, signal) && !signal.aborted) journal.confirm(owner, id);
      } catch {
        if (!signal.aborted) console.warn('[session-lead] Could not reconcile a pending answer');
      }
    }
  };
  const onStreamStatus = (status: GlobalStreamStatus) => {
    if (status.type === 'connect') {
      recovery?.abort();
      recovery = new AbortController();
      safely(publications.recover);
      reviews.connect(recovery.signal);
      void recoverAnswers(recovery.signal).catch(() => console.warn('[session-lead] Could not read pending answers'));
      void runtime.resumeSleep();
      if (complete()) void recoverActivity(recovery.signal);
    } else if (status.type === 'disconnect' || status.type === 'error') {
      recovery?.abort();
      clearTimeout(activityRetry);
      runtime.pauseResume();
      safely(team.disconnect);
    }
  };

  const projection = async (id: string, metadata: SessionMetadata | null | undefined, before?: number, compact = false, directionId?: string, language: Language = DEFAULT_LANGUAGE) => {
    const digest = readLead(metadata)?.digest;
    if (!complete() || !roster.hasSnapshot()) waitingForIndex.add(id);
    if (directionId) {
      const pools = overview.poolInput(id).pools;
      const detail = directions.project(id, digest, pools, 0, roster.live(id), roster.known, team.continuing, team.background, { compact: false, directionId });
      return { direction: detail.directions[0] ?? null };
    }
    const snapshot = overview.overview(id, before, await recapFacts(id, metadata), language);
    return {
      ...snapshot, evidence: compact ? [] : snapshot.evidence, strategy: strategy.state(id),
      ...directions.project(id, digest, snapshot.pools, snapshot.activeMs, roster.live(id), roster.known, team.continuing, team.background, { compact }),
    };
  };
  const readTeam = createTeamStatus({ journal, directions, roster, steps, isHeld: team.isHeld, complete, readWaits, readPoolStatus });
  const ownerTeam = async (owner: string, fullReports = false) => {
    if (await isLead(owner)) {
      const lead = readLead(await readSessionMetadata(owner, { directory: '' }), indexed(owner)?.parentID);
      if (lead) return readTeam(owner, lead.digest, undefined, fullReports);
    }
    const own = ownSessionsSchema.parse(await executeControl('session.list', { mine: true }, undefined, { contextSessionId: owner }));
    return readTeam(owner, undefined, observedTeam(own, Date.now()), fullReports);
  };
  const boardSources: Parameters<typeof createWorkBoard>[0] = {
    readSquads, readRuns, createError, database: journal.database,
    readLastReply: async (sessionID, assignmentId) => {
      const directory = await resolveSessionDirectory(sessionID);
      if (directory === null) return null;
      const { data } = await openCode(directory).message.list({ sessionID, order: 'desc', limit: 100 }, { signal: AbortSignal.timeout(10_000) });
      let reply = '';
      for (const record of data) {
        if (record.type === 'user') return record.id === assignmentId ? reply : null;
        if (record.type === 'assistant' && !reply) {
          reply = record.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('').trim();
        }
      }
      return null;
    },
    judged: overviewChanged, readTeam: ownerTeam,
  };
  const board = createWorkBoard(boardSources);
  const recapFacts = async (id: string, metadata: SessionMetadata | null | undefined) => {
    let squads: ReturnType<typeof readSquads>['squads'] = [];
    const snapshot = await createWorkBoard({ ...boardSources, readSquads: owner => {
      const source = readSquads(owner);
      squads = source.squads;
      return source;
    } }).units(id);
    return summaryFacts(metadata, snapshot, squads);
  };
  const userBoard = createUserBoard({
    board, createError, isHeld: team.isHeld, readSquad: (owner, poolId) => readSquads(owner, poolId).squads,
    readNodes: (owner) => new Map([...directions.inventory(owner).workers].flatMap(([key, { sessionId, machine }]) => (machine && key !== sessionId ? [[sessionId, key.slice(0, -sessionId.length - 1)] as const] : []))),
  });
  const actions = createLeadActions({
    publish: chatReplies.publish,
    board, userBoard,
    directions, changedOverview: overviewChanged,
    answerAdmitted,
    journal, readPool,
    readTeam,
    overview: async (id, metadata, before, compact, directionId, locale) => projection(id, metadata, before, compact, directionId,
      directionId ? DEFAULT_LANGUAGE : await overviewLanguage(locale)),
    refreshOverview: async (id, directory, metadata, compact, locale) => {
      const language = await overviewLanguage(locale);
      await overview.ensureSummary(id, directory, await recapFacts(id, metadata), language);
      return projection(id, await readSessionMetadata(id, { directory }), undefined, compact, undefined, language);
    },
    strategy: async (id, _directory, enabled, metadata, compact, locale) => {
      const language = await overviewLanguage(locale);
      strategy.toggle(id, enabled);
      return projection(id, metadata, undefined, compact, undefined, language);
    },
    getSession: async (sessionId) => {
      const directory = await resolveSessionDirectory(sessionId) ?? '';
      return { id: sessionId, directory, metadata: await readSessionMetadata(sessionId, { directory }), parentID: indexed(sessionId)?.parentID };
    },
    updateMetadata,
    hasAvailableIcon,
    briefs,
    handOver: handover.handOver,
    createError,
  });

  const refreshBriefEntry = async (sessionId: string) => {
    const directory = await resolveSessionDirectory(sessionId) ?? '';
    const lead = readLead(await readSessionMetadata(sessionId, { directory }));
    if (!lead) return false;
    const updated = await syncBriefEntry(sessionId, directory, journal.index(sessionId));
    return updated && Boolean((await briefs.read(sessionId))?.trim());
  };

  const startsWorkflowWithoutApproval = async (sessionId: string) => {
    const settings = await readWorkflowSettings();
    if (settings?.agentWorkflowAutoApprove === true) return true;
    if (settings?.agentWorkflowAutoApproveLeads !== true) return false;
    return readLead(await readSessionMetadata(sessionId, { directory: '' }).catch(() => null)) !== null;
  };

  const registerRoutes = (app: Application, express: Pick<ExpressFactory, 'json'>, authorize: (req: Pick<Request, 'socket' | 'headers'>) => boolean) => {
    app.post('/api/openchamber/agent-tool/lead-review', express.json({ limit: '32kb' }), (req, res) => {
      if (!authorize(req)) return res.sendStatus(401);
      const args = reviewCallback.safeParse(req.body).data;
      const answer = args && reviews.handle(args);
      return answer ? res.json(answer) : res.sendStatus(403);
    });
    app.post<{ sessionID?: unknown }>('/api/openchamber/agent-tool/lead-compaction', express.json({ limit: '16kb' }), async (req, res) => {
      if (!authorize(req)) return res.status(401).json({ error: 'Unauthorized' });
      const sessionID = asNonEmptyString(req.body?.sessionID);
      if (!sessionID) return res.json({ summary: null });
      const refreshed = await refreshBriefEntry(sessionID).catch((error: Error) => {
        console.warn('[session-lead] brief entry refresh failed:', error.message);
        return false;
      });
      const summary = await resolveSessionDirectory(sessionID).then((directory) => runtime.sleepSummary(sessionID, directory ?? '')).catch(() => null);
      return res.json({ summary: refreshed ? summary : null });
    });
  };

  return {
    observeReview: reviews.observe,
    alarmSources: { readTeam: (owner: string) => ownerTeam(owner, true), readSquads },
    observeDelegations: directions.observeDelegations,
    readTeamRules: async (owner: string) => {
      const rules = await briefs.readTeamRules(owner);
      return rules && await isLead(owner) ? rules : null;
    },
    remoteRuleRecipients: async (owner: string) => {
      await directions.loadRemote();
      const { workers, members, closedDelegations } = directions.inventory(owner);
      return [...workers].flatMap(([key, worker]) => {
        if (!worker.machine || worker.parent !== owner || closedDelegations.has(key)
          || (!worker.pool && !members.has(key))) return [];
        return [{ nodeId: key.slice(0, -worker.sessionId.length - 1), sessionId: worker.sessionId, owner: worker.pool ?? owner }];
      });
    },
    isLead,
    watchWork: team.watchWork, teamWorking: team.working, overviewChanged,
    readRemoteTeam: (owner: string) => directions.remoteTeam(owner, team.isBusy),
    inventoryChanged: (change?: SessionIndexChange) => {
      if (change?.before && !change.after) steps.delete(change.before.id);
      directions.inventoryChanged(change);
    },
    usageChanged: (entry: IndexedSession) => {
      if (entry.parentID) stepped(entry.id);
      directions.usageChanged(entry);
    },
    job: (payload: Parameters<typeof team.onInbox>[0], node?: string) => safely(() => team.background?.observe(payload, node)),
    waitingPage: (change: Parameters<typeof team.page>[0]) => safely(() => team.page(change)),
    workflow: (run: Parameters<typeof roster.workflow>[1], identity?: Parameters<typeof roster.workflow>[2]) => safely(() => {
      const owner = run.parentSessionId && team.ownerOf(run.parentSessionId);
      if (owner) roster.workflow(owner, run, identity);
    }),
    readBriefForEntry: async (id: string) => {
      await startFileWatch();
      return leadBriefEntry(briefs, id);
    },
    poolChanged: (owner: string, pool?: Parameters<typeof team.poolChanged>[1]) => safely(() => {
      const lead = team.poolChanged(owner, pool);
      if (lead) overviewChanged(lead);
    }),
    recordReport: (owner: string, id: string, message: DispatchResultMessage) => safely(() => {
      if (!eligible(owner) || !overview.recordReport(owner, id, message)) return;
      if (message.metadata.assignment) directions.reported(owner, id);
      const { origin, sessionID, title, status } = message.metadata;
      if (origin) {
        const key = `${origin.id}:${sessionID}`;
        team.forget(key);
        roster.record(owner, { nodeId: origin.id, sessionId: sessionID, parentSessionId: owner, title, name: origin.name, settled: status !== 'waiting' });
      }
      overviewChanged(owner);
    }),
    onInbox: (value: Parameters<typeof team.onInbox>[0], node?: string) => safely(() => team.onInbox(value, node)),
    indexChanged: (id?: string, previousParent?: string | null) => safely(() => {
      if (complete() && !hasLeads()) {
        if (!dormant) {
          clearTimeout(activityRetry);
          team.disconnect();
          dormant = true;
        }
        return;
      }
      team.indexChanged(id);
      if (id && dormant && complete() && recovery && !recovery.signal.aborted) void recoverActivity(recovery.signal);
      else if (id && eligible(id) && complete() && recovery && !recovery.signal.aborted) {
        void recoverRecaps(recovery.signal, id).catch(() => console.warn('[session-lead] Could not read the restored team summary'));
      }
      if (!id && complete()) {
        publishReady();
        if (recovery && !recovery.signal.aborted) void recoverActivity(recovery.signal);
        return;
      }
      const parent = id && indexed(id)?.parentID;
      const old = previousParent && team.ownerOf(previousParent);
      const owner = parent && team.ownerOf(parent);
      if (owner) overviewChanged(owner);
      if (old && old !== owner) overviewChanged(old);
    }),
    observeRemote: (event: TranslatedEvent, id: string, parent: string | null) => {
      if (event.type === 'session.deleted' && 'sessionID' in event.properties) steps.delete(`${id}:${event.properties.sessionID}`);
      if (hasLeads()) safely(() => team.observe(event, { id, parent }));
    },
    remoteAncestor: (nodeId: string, sessionId: string, parent: string | null) => safely(() => {
      const owner = parent && team.ownerOf(parent);
      if (owner && parent && !roster.parent(`${nodeId}:${sessionId}`)) roster.record(owner, { nodeId, sessionId, parentSessionId: parent, settled: false });
    }),
    dropNode: (id: string) => safely(() => team.dropNode(id)),
    connectedNode: (id: string) => safely(() => team.background?.connected(id)),
    remotePending: (id: string) => safely(() => team.remotePending(id)),
    needsRemoteStatus: (node: string, id: string) => !roster.known(`${node}:${id}`) && Boolean(roster.parent(`${node}:${id}`)),
    stop: () => { files.stop(); recovery?.abort(); clearTimeout(activityRetry); publications.stop(); runtime.stop(); safely(team.disconnect); journal.close(); },
    actions: { ...actions, eligible },
    chatReplies,
    processPayload: (event: TranslatedEvent, directory: string) => {
      runtime.processPayload(event, directory);
      if (event.type === 'session.deleted' || event.type === 'session.status' && event.properties.status?.type === 'busy') {
        const owner = 'sessionID' in event.properties && asNonEmptyString(event.properties.sessionID);
        if (owner) chatReplies.cancelIdle(owner);
      }
      if (event.type === 'session.idle' || event.type === 'session.error') {
        const owner = 'sessionID' in event.properties && asNonEmptyString(event.properties.sessionID);
        if (owner) publications.idle(owner);
      }
      if (hasLeads() || event.type === 'session.deleted') safely(() => team.observe(event));
    },
    onStreamStatus,
    pauseResume: runtime.pauseResume,
    startsWorkflowWithoutApproval,
    registerRoutes,
  };
};
