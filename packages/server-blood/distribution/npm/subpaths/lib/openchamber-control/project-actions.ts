import { createHash, randomUUID } from 'node:crypto';
import { binding } from '../../native.js';
import { getCheckedOutBranch, isLinkedWorktree } from '../git/service.js';
import { actionPlatformOf, isActionForPlatform } from '../projects/project-setup.js';
import { remoteDirectoryKind } from '../upstreams/remote-directory.js';
import { probeUrl as probe, waitForRun } from './action-readiness.js';
import { OpenChamberControlError } from './error.js';
import type * as API from '../../../contracts/lib/openchamber-control/project-actions.js';
export type * from '../../../contracts/lib/openchamber-control/project-actions.js';

type Dependencies = API.ProjectActionsDependencies;
type Tool = ReturnType<typeof API.createProjectActionsTool>;
type Result = Awaited<ReturnType<Tool['execute']>>;
type Listed = Extract<Result, { actions: unknown[] }>;
type Runtime = NonNullable<ReturnType<Dependencies['getTerminalRuntime']>>;
type Run = ReturnType<Runtime['listTerminals']>[number];
type Settings = Awaited<ReturnType<Dependencies['readSettings']>>;
type Setup = Awaited<ReturnType<Dependencies['readProjectSetup']>>;
type Entry = { directory: string; action: Setup['projectActions'][number]; needsTrust: boolean };
type Failure = typeof OpenChamberControlError;
type Checkout = Parameters<typeof API.fillOpenUrlTemplate>[1];
type Session = string | null;
type Decision = { start: Entry } | { stop: string; result: Result } | Result;
const digest = (label: string) => createHash('sha256').update(label).digest('hex').slice(0, 6);
const fill = binding<(value: string, checkout: Checkout, hash: typeof digest) => string>('control.url');
export const fillOpenUrlTemplate: typeof API.fillOpenUrlTemplate = (value, checkout) => fill(value, checkout, digest);
const project = binding<(settings: Settings, path: string) => string | undefined>('control.project');
const entries = binding<(setup: Setup, filter: typeof isActionForPlatform, platform: ReturnType<typeof actionPlatformOf>,
  path: string, directory: string) => Entry[]>('control.entries');
const tool = binding<(settings: Settings, directory: Session, remote: typeof remoteDirectoryKind,
  runtime: Dependencies['getTerminalRuntime'], error: Failure) => Runtime>('control.tool');
const select = binding<(entries: Entry[] | null, runtime: Runtime, action: string,
  input: Parameters<Tool['execute']>[1], session: Session, error: Failure) => Decision>('control.selected');
const describe = binding<(entries: Entry[], runtime: Runtime, action: 'actions.list', entry: Entry, session: Session,
  error: Failure, url: string | undefined) => Listed['actions'][number]>('control.selected');
const sessionFields = binding<(settings: Settings, entry: Entry, id: string) => Parameters<Runtime['createSession']>[0]>('control.session');
const mine = binding<(runtime: Runtime, id: string, run: Run | undefined, session: Session) => boolean>('control.outcome');
const outcome = binding<(runtime: Runtime, id: string, run: Run | undefined, session: Session,
  ready: Awaited<ReturnType<typeof waitForRun>>, error: Failure, entry: Entry, url: string | undefined, limit: number) => Result>('control.outcome');
const owned = binding<(runs: Run[], session: string) => string[]>('control.owned');

async function checkout(directory: string) {
  return { branch: await getCheckedOutBranch(directory), linkedWorktree: await isLinkedWorktree(directory) };
}

export const createProjectActionsTool: typeof API.createProjectActionsTool = ({
  readSettings, getTerminalRuntime, projectPathFor, readProjectSetup, readCheckout = checkout, platform = process.platform,
  probeUrl = probe, readyWait = { limitMs: 120_000, pollMs: 1_000 },
}) => {
  const target = actionPlatformOf(platform);
  const starting = new Map<Session, { pending: number; ended: boolean }>();
  async function load(directory: string, settings: Settings) {
    const path = await projectPathFor(directory);
    const id = project(settings, path);
    return id ? entries(await readProjectSetup(id), isActionForPlatform, target, path, directory) : null;
  }
  async function resolveUrl({ directory, action: { openUrl } }: Entry) {
    if (!openUrl) return undefined;
    if (!/\{(?:branch|worktree)\}/.test(openUrl)) return openUrl;
    const current = await readCheckout(directory).catch(() => null);
    return current ? fillOpenUrlTemplate(openUrl, current) : undefined;
  }
  async function start(runtime: Runtime, settings: Settings, entry: Entry, session: Session) {
    const active = starting.get(session) ?? { pending: 0, ended: false };
    active.pending++;
    starting.set(session, active);
    try {
      const request = `agent-${randomUUID()}`;
      const fields = sessionFields(settings, entry, request);
      let id: string;
      try {
        id = await runtime.createSession(fields, session ?? undefined);
      } catch (cause) {
        throw new OpenChamberControlError(`Could not start ${entry.action.name}: ${cause instanceof Error ? cause.message : String(cause)}`, 400);
      }
      const run = runtime.listTerminals({ directory: entry.directory }).find(item => item.sessionId === id);
      if (request === id && active.ended) {
        await runtime.closeTerminal(id);
        throw new OpenChamberControlError(`${entry.action.name} was not started: this session was archived or deleted meanwhile`, 409);
      }
      return { id, started: id === request, run };
    } finally {
      active.pending--;
      if (!active.pending) starting.delete(session);
    }
  }
  return {
    async hasActions(directory) {
      if (!directory || remoteDirectoryKind(directory) !== null) return false;
      const settings = await readSettings().catch(() => null);
      return settings?.agentActionsToolEnabled === true && Boolean((await load(directory, settings).catch(() => null))?.length);
    },
    async execute(action, input, { directory, sessionId, signal }) {
      const settings = await readSettings().catch(() => null);
      const runtime = tool(settings, directory, remoteDirectoryKind, getTerminalRuntime, OpenChamberControlError);
      const actions = await load(directory ?? '', settings);
      if (action === 'actions.list' && actions) {
        const rows = await Promise.all(actions.map(async entry =>
          describe(actions, runtime, 'actions.list', entry, sessionId, OpenChamberControlError, await resolveUrl(entry))));
        return { platform: target ?? platform, actions: rows };
      }
      const result = select(actions, runtime, action, input, sessionId, OpenChamberControlError);
      if ('stop' in result) {
        await runtime.closeTerminal(result.stop);
        return result.result;
      }
      if (!('start' in result)) return result;
      const entry = result.start;
      const url = await resolveUrl(entry);
      const { id, started, run } = await start(runtime, settings, entry, sessionId);
      const ready = await waitForRun({ readTerminal: runtime.readTerminal, probe: probeUrl, ...readyWait }, id,
        { url: url ?? null, waitForExit: started || mine(runtime, id, run, sessionId), signal });
      return outcome(runtime, id, started ? undefined : run, sessionId, ready, OpenChamberControlError, entry, url, readyWait.limitMs);
    },
    async stopSessionRuns(session) {
      const active = starting.get(session);
      if (active) active.ended = true;
      const runtime = getTerminalRuntime();
      if (!runtime) return 0;
      const ids = owned(runtime.listTerminals(), session);
      await Promise.allSettled(ids.map(id => runtime.closeTerminal(id)));
      return ids.length;
    },
  };
};
