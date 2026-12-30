import crypto from 'node:crypto';
import { mkdtempSync, promises as fsPromises, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import { expect, vi } from 'vitest';
import { createAgentToolRuntime } from '../agent-tool/runtime.js';
import { createOpenChamberControlService } from '../openchamber-control/service.js';
import { isActionDenied } from '../opencode/permission-rules.js';
import { createLeadActions } from '../session-lead/actions.js';
import { createWorkflowAgentSessions } from '../workflows/agent-session.js';
import { createFakeOpenCode } from '../workflows/agent-session.test-support.js';
import { createPoolServer } from './server.js';
import { createWatchRuntime } from '../watch/runtime.js';
import { createWorkBoard } from '../work-board/board.js';
import { openOrchestrator } from '../orchestrator/database.js';
import { createSessionKnowledgeRuntime } from '../session-knowledge/runtime.js';

// Each session has its own transcript. A follow-up keeps the original idle records.
function workers() {
  const sessions = new Map();
  const owner = createFakeOpenCode({ sessionId: 'ses_owner' });
  const prompts = [];
  const local = createWorkflowAgentSessions({
    ...owner.options,
    fetchImpl(url, init) {
      const { pathname, searchParams } = new URL(String(url));
      if (pathname === '/api/session/active') return Response.json({ data: Object.fromEntries(
        [...sessions].filter(([, session]) => session.state.active).map(([id]) => [id, { type: 'running' }])) });
      if (pathname === '/api/model') return Response.json({ data: [{ providerID: 'fixture', id: 'approved', limit: { context: 200000 } }] });
      let id = pathname.split('/')[3];
      if (pathname === '/api/session' && init?.method === 'POST') {
        id = `ses_worker${sessions.size}`;
        sessions.set(id, createFakeOpenCode({ sessionId: id }));
      }
      const [, jobId] = /^\/api\/(?:shell|experimental\/job)\/([^/]+)/.exec(pathname) ?? [];
      const jobOwner = [...sessions.values()].find(({ state }) => jobId && state.jobs.some((job) => job.id === jobId));
      const session = jobOwner ?? sessions.get(searchParams.get('sessionID') ?? id) ?? owner;
      if (pathname.endsWith('/prompt')) {
        const { poolFence, poolId } = session.state.metadata.openchamber;
        prompts.push({ id, poolFence, poolId, session, text: JSON.parse(init.body).text });
      }
      return session.options.fetchImpl(url, init);
    },
  });
  return { local, prompts, sessions, notes: owner.state.notes };
}

export async function runSquad(tasks, scenario, limit = 2, lead = false, wakeOnDone) {
  const dataDir = mkdtempSync(join(tmpdir(), 'squad-flow-'));
  const { local, prompts, notes, sessions } = workers();
  const owner = 'ses_owner';
  let deliveryHeld = false;
  const listeners = new Set();
  const events = { subscribeEvent(fn) { listeners.add(fn); return () => listeners.delete(fn); } };
  const emit = (worker, type, data = {}) => {
    for (const fn of listeners) fn({ payload: { type, data: { sessionID: worker.id, ...data } } });
  };
  const client = () => ({ message: { list: async ({ sessionID }) => ({ data: sessions.get(sessionID).state.records }) },
    shell: { list: async () => ({ data: [...sessions.values()].flatMap(s => Object.values(s.state.shells)) }) },
    experimental: { job: { list: async ({ sessionID }) => sessions.get(sessionID).state.jobs } },
    session: { active: async () => {
      const active = Object.fromEntries([...sessions].filter(([, s]) => s.state.active).map(([id]) => [id, { type: 'running' }]));
      if (await deliveryHeld) active[owner] = { type: 'running' };
      return active;
    }, get: async ({ sessionID }) => ({
    id: sessionID, location: { directory: dataDir }, metadata: lead && sessionID === owner
      ? { openchamber: { lead: { at: 1 } } } : sessions.get(sessionID)?.state.metadata,
  }) } });
  const instructions = new Map();
  const knowledge = createSessionKnowledgeRuntime({
    readSessionMetadata: async id => sessions.get(id)?.state.metadata,
    instructionEntries: {
      put: async (id, _, key, value) => instructions.set(`${id}:${key}`, value),
      remove: async (id, _, key) => instructions.delete(`${id}:${key}`),
    },
  });
  const openWatch = () => lead ? createWatchRuntime({
    asleep: async () => !deliveryHeld,
    dataDir, archiveState: async () => 'active', readUsage: async () => null, recordReport: () => {},
    lead: { known: id => id === owner, check: async id => id === owner },
    send: async message => notes.push(message), readWork: async (id, requested) => runtime.work(id, requested),
  }) : undefined;
  let watchRuntime = openWatch();
  const open = () => createPoolServer(dataDir, local, { shutdown() {} }, client, async () => ({}), (id, pool) => {
    if (pool.running) watchRuntime?.started(id);
    watchRuntime?.reports.check(id);
  },
    undefined, events, watchRuntime?.reports.acceptNote, lead ? { readTeamRules: async () => 'Use a scratch folder.', syncTeam: knowledge.syncTeam } : undefined);
  let runtime = open();
  const poolRuntime = { executeAction: (...args) => runtime.executeAction(...args), readCaller: (id) => runtime.readCaller(id),
    details: (...args) => runtime.details(...args) };
  const db = openOrchestrator(dataDir);
  const leadActions = createLeadActions({
    getSession: async id => ({ id, metadata: { openchamber: { lead: { at: 1 } } } }),
    createError: message => new Error(message),
    board: createWorkBoard({
      database: () => db, createError: message => new Error(message), now: () => Date.now(),
      readTeam: async () => ({ complete: true, members: [], totals: { lead: {} } }),
      readRuns: async () => [], readSquads: (id, pool) => runtime.squads(id, pool),
    }),
  });
  const connect = () => createOpenChamberControlService({ poolRuntime, watchRuntime, leadActions });
  let control = connect();
  const tools = createAgentToolRuntime({ crypto, fsPromises, path, instanceDir: dataDir, executeAction: (...args) => control.execute(...args) });
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  const tick = () => vi.advanceTimersByTimeAsync(tasks === null ? 5500 : 5000);
  const restart = async () => {
    runtime.shutdown();
    watchRuntime?.stop();
    watchRuntime = openWatch();
    control = connect();
    runtime = open();
    await watchRuntime?.reconcile();
    runtime.wake();
    await tick();
  };
  try {
    const { squadId } = await control.execute('squad.create', { wakeOnDone, squad: {
      ...tasks === null ? { outcome: 'Prepare release', authority: 'Choose tools' } : { goal: 'Prepare release', tasks },
      approvedModels: ['fixture/approved'], limit,
    } }, dataDir, { contextSessionId: owner });
    const act = async (action, squad, worker) => {
      const tool = action === 'report.send' ? 'openchamber_report' : 'openchamber';
      if (worker) expect(isActionDenied(worker.session.state.permissions, tool)).toBe(false);
      const result = await tools.execute({
        tool, sessionID: worker?.id ?? owner, poolFence: worker?.poolFence,
        input: tool === 'openchamber_report' ? { action, ...squad } : { action, squadId: worker ? undefined : squadId,
          squad: squad ?? (action === 'squad.status' || action === 'squad.result' ? { all: true } : {}) },
      });
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    };
    const report = (worker, summary, extra) => act('report.send',
      { state: 'done', outcome: 'pass', summary, evidence: [summary], ...extra }, worker);
    const idle = async (worker, total) => {
      worker.session.reportTurn('See my submitted report.');
      if (total) Object.assign(worker.session.state.records[1], { model: { providerID: 'fixture', id: 'approved' }, tokens: { total } });
      await tick();
    };
    await tick();
    const call = async (action, input = {}, worker) => {
      if (worker) expect(isActionDenied(worker.session.state.permissions, 'openchamber')).toBe(false);
      const result = await tools.execute({ tool: 'openchamber', sessionID: worker?.id ?? owner, poolFence: worker?.poolFence, input: { action, ...input } });
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    };
    await scenario({ db, emit, runtime: poolRuntime, restart, owner, prompts, notes, tick, act, report, idle, instructions, squads: () => runtime.squads(owner), call, squadId,
      hold: value => { deliveryHeld = value; }, flush: () => watchRuntime.reconcile(),
      saved: () => JSON.parse(db.get('SELECT body FROM pools WHERE id=?', [prompts[0].poolId]).body) });
  } finally {
    db.close();
    watchRuntime?.stop();
    runtime.shutdown();
    local.stop();
    vi.useRealTimers();
    rmSync(dataDir, { recursive: true, force: true });
  }
}
