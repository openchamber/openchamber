import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { z } from 'zod';
import { binding } from '../../native.js';
import { TerminalHistory } from '../../terminal-history.js';
import { resolvePosixPtyLaunch } from '../inherited-env.js';
import { isRecord, isString } from '../shared/object-guards.js';
import { UI_PASSWORD_VARIABLES } from '../ui-auth/password-env.js';
import type { WebSocket, WebSocketServer as SocketServer } from '../shared/websocket-contracts.js';
import type { Request } from '../shared/http-contracts.js';
import { terminalChildEnv } from './child-env.js';
import { sanitizeTerminalHistoryChunk } from './history.js';
import { terminalPlainText } from './plain-text.js';
import { loadTerminalPtyProvider, windowsPty } from './pty-provider.js';
import { buildTerminalShellLaunch, createTerminalShellResolver, normalizeTerminalShell, terminalShellLaunches } from './shells.js';
import { shutdownTerminalProcesses } from './shutdown.js';
import { createTerminalSocketUpgradeHandler } from './socket-upgrade.js';
import { createTerminalWsControlFrame, readTerminalWsControlFrame, TERMINAL_WS_MAX_PAYLOAD_BYTES } from './terminal-ws-protocol.js';
import { consumeTerminalThemeQueries, terminalThemeModeReport } from './theme-response.js';
import type { TerminalHistoryPending } from '../../../contracts/lib/terminal/history.js';
import type { TerminalWsJsonObject } from '../../../contracts/lib/terminal/terminal-ws-protocol.js';
import type { TerminalLaunchMode, TerminalShellPreference } from '../../../contracts/lib/terminal/shells.js';
import type { TerminalThemeMode } from '../../../contracts/lib/terminal/theme-response.js';
import type * as API from '../../../contracts/lib/terminal/runtime.js';
export type * from '../../../contracts/lib/terminal/runtime.js';
export { loadTerminalPtyProvider };

type Fields = API.TerminalRequestFields;
type Pty = API.TerminalPty;
type Provider = API.TerminalPtyProvider;
type Exit = Parameters<Parameters<Pty['onExit']>[0]>[0];
type Launch = { mode: TerminalLaunchMode; command: string | null; purpose: API.TerminalPurpose; shell: TerminalShellPreference; loginShell: boolean };
type Appearance = { themeMode: TerminalThemeMode; terminalBackground: unknown; terminalForeground: unknown };
type Event = { process: Pty } & ({ data: string } | { exit: Exit });
type Output = { raw: string; replay: string };
type Session = Launch & Appearance & {
  id: string; cwd: string; cols: number; rows: number; createdAt: number; lastActivity: number;
  process: Pty | null; backend: Provider['backend']; shellExecutable: string; status: 'running' | 'exited'; exitCode: number | null; signal: number | null;
  sequence: number; history: TerminalHistory; historyPending: TerminalHistoryPending; themePending: string; themeModeEnabled: boolean;
  events: Event[]; draining: boolean; retired: boolean; output: Output | null; window: NodeJS.Timeout | null;
};
type Pending = Launch & { cwd: string; cancelled: boolean; ready: Promise<Session> };
type Connection = { socket: WebSocket; attached: Set<string> };
interface Paths { resolve(cwd: Fields['cwd']): string }
const sameAction = binding<(a: API.TerminalPurpose, b: API.TerminalPurpose) => boolean>('spaces.terminalAction');
const conflict = binding<(current: Launch, wanted: Launch, pending: boolean) => string | null>('spaces.terminalConflict');
const plain = Object.freeze({ type: 'terminal' as const });
const inputLimit = 65536;
const hidden = ['ARGV0', 'NODE_CHANNEL_FD', ...UI_PASSWORD_VARIABLES];
const maximum = 'Maximum terminal sessions reached';
const closedEarly = 'Terminal session was closed during creation';
const frame = z.object({ v: z.literal(3), t: z.string(), s: z.string().catch(''), d: z.string().catch(''), z: z.unknown() });
const dimensions = z.object({ cols: z.number().int().min(1).max(1000), rows: z.number().int().min(1).max(500) });
const exitCodes = z.object({ exitCode: z.int().nullable().catch(null), signal: z.int().nullable().catch(null) });
const thrown = z.object({ message: z.string().optional().catch(() => undefined), code: z.string().optional().catch(() => undefined) });
const identifier = z.string().trim().min(1).max(128);
const fieldsOf = ({ body }: Request): Fields => isRecord(body) ? body : {};
const ignore = () => undefined;

function modeOf({ mode, command }: Fields): Pick<Launch, 'mode' | 'command'> {
  if (mode != null && mode !== 'interactive' && mode !== 'command') throw new Error('Invalid terminal mode');
  if (mode !== 'command') {
    if (command != null) throw new Error('Interactive terminal create does not accept a command');
    return { mode: 'interactive', command: null };
  }
  const text = isString(command) ? command.trim() : '';
  if (!text) throw new Error('Terminal command is required');
  if (text.length > inputLimit) throw new Error('Terminal command exceeds the input limit');
  return { mode: 'command', command: text };
}
function purposeOf({ purpose: raw }: Pick<Fields, 'purpose'>, agentSessionId?: string): API.TerminalPurpose {
  const value = isRecord(raw) ? raw : null;
  if (raw == null) return plain;
  if (!value || value.type !== 'terminal' && value.type !== 'project-action') throw new Error('Invalid terminal purpose');
  if (value.type === 'terminal') return plain;
  const actionId = identifier.safeParse(value.actionId).data;
  if (!actionId) throw new Error('Terminal project action id is required');
  const executionId = identifier.safeParse(value.executionId).data;
  if (!executionId) throw new Error('Terminal execution id is required');
  return { type: 'project-action', actionId, executionId, ...(agentSessionId && { agentSessionId }) };
}
const appearance = ({ themeMode, terminalBackground, terminalForeground }: API.TerminalAppearanceInput): Appearance =>
  ({ themeMode: themeMode === 'light' ? 'light' : 'dark', terminalBackground, terminalForeground });
function failure<Failure>(error: Failure, fallback: string) {
  const { message, code } = thrown.safeParse(error).data ?? {};
  return { error: message || fallback, ...(code !== undefined && { code }) };
}
function send(socket: WebSocket, message: TerminalWsJsonObject, gzip = false) {
  if (socket.readyState !== 1) return;
  try {
    const data = createTerminalWsControlFrame({ v: 3, ...message }, { gzip });
    if (socket.bufferedAmount + data.length > 4 * 1024 * 1024) socket.terminate();
    else socket.send(data, { binary: true });
  } catch { return; }
}
function attempt(run: () => void) {
  try { run(); } catch { return; }
}
function kill(pty: Pty, force: boolean) {
  const grouped = process.platform !== 'win32' && Number.isInteger(pty.pid) && pty.pid > 0;
  if (grouped) attempt(() => process.kill(-pty.pid, force ? 'SIGKILL' : 'SIGTERM'));
  attempt(() => pty.kill(force ? 'SIGKILL' : undefined));
}
function discard(session: Session) {
  if (session.window) clearTimeout(session.window);
  session.window = null;
  session.output = null;
}
const clean = () => ({ history: new TerminalHistory(), historyPending: '' as const, themePending: '', themeModeEnabled: false });

export const createTerminalRuntime: typeof API.createTerminalRuntime = ({
  app, server, fs, path, uiAuthController, tunnelAuthController, buildAugmentedPath, searchPathFor, isExecutable, isRequestOriginAllowed,
  rejectWebSocketUpgrade, TERMINAL_INPUT_WS_HEARTBEAT_INTERVAL_MS: heartbeatMs, loadPtyProvider = loadTerminalPtyProvider,
  terminalTerminationGraceMs = 1000, shutdownProcesses = shutdownTerminalProcesses, environmentRuntime, broadcastUiEvent = ignore, logger = console,
}) => {
  const runtime = process.versions.bun ? 'bun' : 'node';
  const sessions = new Map<string, Session>();
  const creating = new Map<string, Pending>();
  const restarting = new Map<string, Promise<void>>();
  const connections = new Set<Connection>();
  const terminations = new Set<Promise<void>>();
  const shells = createTerminalShellResolver({ fs, path, searchPathFor, isExecutable, buildAugmentedPath });
  let provider: Provider | Promise<Provider> | undefined;
  let stopping: Promise<void> | undefined;
  let sockets: SocketServer | null = new WebSocketServer({ noServer: true, maxPayload: TERMINAL_WS_MAX_PAYLOAD_BYTES });
  const changed = () => broadcastUiEvent({ type: 'openchamber:terminal-sessions-changed', properties: {} });
  const paths: Paths = path;

  async function spawn(options: { cwd: string; cols: number; rows: number; themeMode: unknown; shell: unknown; loginShell: boolean } & Pick<Launch, 'mode' | 'command'>) {
    const { cwd, cols, rows, themeMode, shell, loginShell, mode, command } = options;
    provider ??= loadPtyProvider();
    const { backend, spawn: open } = await provider;
    const chosen = await shells.resolve(shell == null || isString(shell) ? shell : '', { loginShell });
    const host = { ...process.env, PATH: buildAugmentedPath() };
    const inherited = await environmentRuntime?.applyToDirectory(cwd, host, { refresh: true }) ?? host;
    let last = new Error('No executable shell found');
    for await (const { executable, loginShell: login } of terminalShellLaunches(chosen, loginShell)) {
      try {
        const env = terminalChildEnv(inherited, themeMode === 'light');
        const shellLaunch = buildTerminalShellLaunch(executable, { mode, command, loginShell: login });
        const launch = resolvePosixPtyLaunch(shellLaunch.executable, shellLaunch.args, hidden);
        const windows = process.platform === 'win32';
        const pty = await open(launch.executable, launch.args, { name: 'xterm-256color', cwd, cols, rows, env, ...(windows && { useConpty: true }) });
        return { process: windows && backend === 'node-pty' ? windowsPty(pty) : pty, backend, shell: chosen.id, shellExecutable: executable, loginShell: login };
      } catch (error) { last = error instanceof Error ? error : new Error(String(error)); }
    }
    throw last;
  }
  function terminate(pty: Pty | null, force = false) {
    if (!pty) return Promise.resolve();
    if (force) { kill(pty, true); return Promise.resolve(); }
    const { promise, resolve: done } = Promise.withResolvers<void>();
    const timer = setTimeout(() => { kill(pty, true); done(); }, terminalTerminationGraceMs);
    let listener: ReturnType<Pty['onExit']> | undefined;
    try { listener = pty.onExit(() => done()); } catch { listener = undefined; }
    kill(pty, false);
    const ended = promise.then(() => {
      clearTimeout(timer);
      listener?.dispose();
      terminations.delete(ended);
    });
    terminations.add(ended);
    return ended;
  }
  function publish(session: Session, event: TerminalWsJsonObject) {
    session.sequence++;
    for (const { socket, attached } of connections) {
      if (attached.has(session.id)) send(socket, { ...event, s: session.id, q: session.sequence });
    }
  }
  function flush(session: Session) {
    const { output } = session;
    discard(session);
    if (output) publish(session, { t: 'output', d: output.raw, ...(output.raw !== output.replay && { r: output.replay }) });
  }
  function openWindow(session: Session) {
    session.window = setTimeout(() => {
      session.window = null;
      if (!session.output) return;
      flush(session);
      openWindow(session);
    }, 12);
  }
  function receive(session: Session, data: string) {
    const { themeMode, terminalBackground: background, terminalForeground: foreground, themeModeEnabled: modeEnabled } = session;
    const theme = consumeTerminalThemeQueries(session.themePending, data, { themeMode, background, foreground, modeEnabled }, { respondToPrimaryDeviceAttributes: true });
    session.themePending = theme.pending;
    session.themeModeEnabled = theme.modeEnabled;
    for (const response of theme.responses) session.process?.write(response);
    const { pending, visible } = sanitizeTerminalHistoryChunk(session.historyPending, data);
    session.historyPending = pending;
    session.history.append(visible);
    session.lastActivity = Date.now();
    const output = session.output ??= { raw: '', replay: '' };
    output.raw += data;
    output.replay += visible;
    if (output.raw.length >= 32768) flush(session);
    else if (!session.window) { flush(session); openWindow(session); }
  }
  function exited(session: Session, exit: Exit) {
    flush(session);
    Object.assign(session, exitCodes.parse(exit), { historyPending: '', themePending: '', status: 'exited', process: null });
    publish(session, { t: 'exit', exitCode: session.exitCode, signal: session.signal });
    if (sessions.get(session.id) === session) changed();
  }
  function drain(session: Session) {
    if (session.draining) return;
    session.draining = true;
    try {
      for (let event = session.events.shift(); event; event = session.events.shift()) {
        if (session.retired || event.process !== session.process) continue;
        if ('data' in event) receive(session, event.data);
        else exited(session, event.exit);
      }
    } finally { session.draining = false; }
  }
  function wire(session: Session, pty: Pty) {
    session.events.length = 0;
    pty.onData(data => { session.events.push({ process: pty, data }); drain(session); });
    pty.onExit(exit => { session.events.push({ process: pty, exit }); drain(session); });
  }
  function detach(id: string, code: string, message: string) {
    for (const { socket, attached } of connections) if (attached.delete(id)) send(socket, { t: 'error', s: id, code, message, fatal: true });
  }
  function drop(session: Session, code: string, message: string) {
    sessions.delete(session.id);
    session.retired = true;
    discard(session);
    detach(session.id, code, message);
  }
  function restyle(session: Session, { themeMode, terminalBackground, terminalForeground }: API.TerminalAppearanceInput) {
    const before = [session.themeMode, session.terminalBackground, session.terminalForeground];
    if (themeMode === 'light' || themeMode === 'dark') session.themeMode = themeMode;
    if (isString(terminalBackground)) session.terminalBackground = terminalBackground;
    if (isString(terminalForeground)) session.terminalForeground = terminalForeground;
    const after = [session.themeMode, session.terminalBackground, session.terminalForeground];
    if (!session.themeModeEnabled || after.every((value, i) => value === before[i])) return;
    try { session.process?.write(terminalThemeModeReport(session.themeMode)); } catch { return; }
  }
  async function directory({ cwd }: Pick<Fields, 'cwd'>) {
    if (!isString(cwd) || !cwd.trim()) throw new Error('cwd is required');
    const invalid = new Error('Invalid working directory');
    const stats = await fs.promises.stat(cwd).catch(error => {
      const missing = isRecord(error) && (error.code === 'ENOENT' || error.code === 'ENOTDIR');
      throw missing ? Object.assign(invalid, { code: 'TERMINAL_CWD_MISSING' }) : invalid;
    });
    if (!stats?.isDirectory()) throw invalid;
    return cwd;
  }

  async function start(id: string, existing: Session | undefined, fields: Fields, size: Pick<Session, 'cols' | 'rows'>, launch: Launch) {
    const cwd = await directory(fields);
    const { themeMode = 'dark' } = fields;
    const spawned = await spawn({ cwd, ...size, ...launch, themeMode });
    if (existing) discard(existing);
    const now = Date.now();
    const next: Session = {
      id, cwd, ...size, ...launch, ...spawned, ...appearance({ ...fields, themeMode }), ...clean(), createdAt: existing?.createdAt ?? now, lastActivity: now,
      sequence: existing?.sequence ?? 0, status: 'running', exitCode: null, signal: null, events: [], draining: false, retired: false, output: null, window: null,
    };
    const session = existing ? Object.assign(existing, next) : next;
    wire(session, spawned.process);
    return session;
  }
  async function create(fields: Fields, agentSessionId?: string): Promise<Session> {
    if (stopping) throw new Error('Terminal runtime is shutting down');
    const { cols = 80, rows = 24, shell = 'auto', loginShell = false, cwd } = fields;
    const size = dimensions.safeParse({ cols, rows }).data;
    if (!size) throw new Error('Invalid terminal dimensions');
    if (loginShell !== true && loginShell !== false) throw new Error('Invalid terminal login mode');
    const preference = isString(shell) ? normalizeTerminalShell(shell) : null;
    if (!preference) throw new Error('Invalid terminal shell');
    const wanted: Launch = { ...modeOf(fields), purpose: purposeOf(fields, agentSessionId), shell: preference, loginShell };
    const id = isString(fields.sessionId) && fields.sessionId.trim() || randomUUID();
    if (id.length > 128) throw new Error('Invalid terminal session id');
    const target = paths.resolve(cwd);
    const isAction = wanted.purpose.type === 'project-action';
    const refuse = (current: Launch, at: string, pending: boolean) => {
      const reason = at === target ? conflict(current, wanted, pending) : 'Terminal session belongs to a different working directory';
      if (reason) throw new Error(reason);
    };
    const same = (item: { cwd: string; purpose: API.TerminalPurpose }) => isAction && paths.resolve(item.cwd) === target && sameAction(item.purpose, wanted.purpose);
    const existing = sessions.get(id);
    let found = existing?.status === 'running' ? existing : undefined;
    if (found) refuse(found, paths.resolve(found.cwd), false);
    found ??= [...sessions.values()].find(session => session.status === 'running' && same(session));
    if (!found) {
      const pending = creating.get(id);
      if (pending) {
        refuse(pending, pending.cwd, true);
        if (isAction) return pending.ready;
      }
      const waiting = pending ?? [...creating.values()].find(item => !item.cancelled && same(item));
      if (waiting) found = await waiting.ready;
    }
    if (found) {
      restyle(found, fields);
      return found;
    }
    const replaced = [...sessions.values()].filter(session => session.id !== id && session.status === 'exited' && same(session));
    if (!existing && sessions.size - replaced.length + creating.size >= 20) throw new Error(maximum);
    const { promise: ready, resolve: done, reject } = Promise.withResolvers<Session>();
    const entry: Pending = { ...wanted, cwd: target, cancelled: false, ready };
    creating.set(id, entry);
    const run = async () => {
      const session = await start(id, existing, fields, size, wanted);
      if (entry.cancelled) {
        const { process: pty } = session;
        session.retired = true;
        session.process = null;
        discard(session);
        await terminate(pty, true);
        throw new Error(closedEarly);
      }
      for (const previous of replaced) {
        if (sessions.get(previous.id) === previous && previous.status === 'exited') drop(previous, 'SUPERSEDED', 'Terminal replaced by a new action run');
      }
      sessions.set(id, session);
      changed();
      return session;
    };
    run().then(done, reject);
    try { return await ready; }
    finally { if (creating.get(id) === entry) creating.delete(id); }
  }
  async function restart(session: Session, body: Fields) {
    const cwd = await directory({ cwd: body.cwd ?? session.cwd });
    const current = () => { if (stopping || sessions.get(session.id) !== session) throw new Error('Terminal session was closed during restart'); };
    current();
    const size = dimensions.safeParse({ cols: body.cols ?? session.cols, rows: body.rows ?? session.rows }).data;
    if (!size) throw new Error('Invalid terminal dimensions');
    const loginShell = body.loginShell ?? false;
    if (loginShell !== true && loginShell !== false) throw new Error('Invalid terminal login mode');
    const style = { themeMode: body.themeMode ?? session.themeMode, terminalBackground: body.terminalBackground ?? session.terminalBackground,
      terminalForeground: body.terminalForeground ?? session.terminalForeground };
    const before = session.process;
    const spawned = await spawn({ cwd, ...size, themeMode: style.themeMode, shell: body.shell ?? 'auto', loginShell, mode: 'interactive', command: null });
    try { current(); } catch (error) { await terminate(spawned.process, true); throw error; }
    flush(session);
    Object.assign(session, spawned, clean(), appearance(style), { cwd, ...size, status: 'running', exitCode: null, signal: null });
    wire(session, spawned.process);
    void terminate(before);
    publish(session, { t: 'restarted', history: '' });
    changed();
    return { sessionId: session.id, ...size, status: session.status };
  }

  function attach({ socket, attached }: Connection, session: Session, gzip: boolean) {
    const { id } = session;
    attached.delete(id);
    flush(session);
    const { sequence: q, history, cols, rows, status, exitCode, signal, mode, purpose, backend: ptyBackend } = session;
    send(socket, { t: 'snapshot', s: id, q, history: history.toString(), cols, rows, status, exitCode, signal, mode, purpose, runtime, ptyBackend }, gzip);
    attached.add(id);
  }
  function handle(connection: Connection, raw: Parameters<typeof readTerminalWsControlFrame>[0]) {
    const { socket } = connection;
    const reject = (code: string, message: string, fatal = false, s?: string) => send(socket, { t: 'error', ...(s && { s }), code, message, fatal });
    const message = frame.safeParse(readTerminalWsControlFrame(raw)).data;
    if (!message) return reject('BAD_FRAME', 'Invalid terminal frame');
    const { t, s: id, d } = message;
    if (t === 'ping') return send(socket, { t: 'pong' });
    if (t === 'hello') return;
    if (!id) return reject('BAD_FRAME', 'Session id required');
    if (t === 'detach') return void connection.attached.delete(id);
    const session = sessions.get(id);
    if (!session) return reject('SESSION_NOT_FOUND', 'Terminal session not found', true, id);
    if (t === 'attach') return attach(connection, session, message.z === 1);
    if (t !== 'write') return;
    if (!d || d.length > inputLimit) return reject('BAD_INPUT', 'Invalid terminal input', false, id);
    if (!session.process) return reject('NOT_RUNNING', 'Terminal is not running', false, id);
    try {
      session.process.write(d);
      session.lastActivity = Date.now();
    } catch { reject('WRITE_FAILED', 'Failed to write to terminal', false, id); }
  }
  sockets.on('connection', socket => {
    const connection: Connection = { socket, attached: new Set() };
    connections.add(connection);
    send(socket, { t: 'hello' });
    const heartbeat = setInterval(() => { try { socket.ping(); } catch { return; } }, heartbeatMs);
    socket.on('error', ignore);
    socket.on('close', () => { clearInterval(heartbeat); connections.delete(connection); });
    socket.on('message', (raw, binary) => {
      if (socket.readyState !== 1) return;
      if (binary) handle(connection, raw);
      else send(socket, { t: 'error', code: 'BAD_FRAME', message: 'Binary control frame required', fatal: false });
    });
  });
  const upgrade = createTerminalSocketUpgradeHandler({
    getWebSocketServer: () => sockets, uiAuthController, tunnelAuthController, isRequestOriginAllowed, rejectWebSocketUpgrade, logger,
  });
  server.on('upgrade', upgrade);

  const describe = ({ id: sessionId, cwd, status, createdAt, mode, purpose }: Session): API.TerminalListing => ({ sessionId, cwd, status, createdAt, mode, purpose });
  const listTerminals: ReturnType<typeof API.createTerminalRuntime>['listTerminals'] = ({ directory: raw } = {}) => {
    const filter = raw?.trim() ? paths.resolve(raw.trim()) : null;
    return [...sessions.values()].filter(session => !filter || paths.resolve(session.cwd) === filter).map(describe);
  };
  async function closeTerminal(id: string | undefined) {
    if (id === undefined) return false;
    const session = sessions.get(id);
    const pending = creating.get(id);
    if (pending) pending.cancelled = true;
    if (!session) {
      await pending?.ready.catch(error => { if (!(error instanceof Error) || error.message !== closedEarly) throw error; });
      return Boolean(pending);
    }
    sessions.delete(id);
    changed();
    flush(session);
    drop(session, 'CLOSED', 'Terminal closed');
    await terminate(session.process);
    await pending?.ready.catch(ignore);
    return true;
  }
  const missing = { error: 'Terminal session not found' };
  app.get('/api/terminal/shells', async (_, res) => {
    try { res.json((await shells.list()).map(({ id, name, supportsLogin }) => ({ id, name, supportsLogin }))); }
    catch (error) { res.status(500).json({ error: failure(error, 'Failed to list terminal shells').error }); }
  });
  app.get('/api/terminal/sessions', (req, res) => {
    const { cwd } = req.query;
    res.json({ sessions: listTerminals(isString(cwd) ? { directory: cwd } : {}) });
  });
  app.post('/api/terminal/touch', (req: Request, res) => {
    const { sessionIds } = fieldsOf(req);
    const found = (Array.isArray(sessionIds) ? sessionIds : []).flatMap(id => sessions.get(id) ?? []);
    for (const session of found) session.lastActivity = Date.now();
    res.json({ touched: found.length });
  });
  app.post('/api/terminal/create', async (req: Request, res) => {
    try {
      const { id: sessionId, cols, rows, status, mode, purpose } = await create(fieldsOf(req));
      res.json({ sessionId, cols, rows, status, mode, purpose });
    } catch (error) {
      const body = failure(error, 'Failed to create terminal session');
      res.status(body.error === maximum ? 429 : 400).json(body);
    }
  });
  app.post('/api/terminal/:sessionId/resize', (req: Request, res) => {
    const session = sessions.get(req.params.sessionId ?? '');
    if (!session) return res.status(404).json(missing);
    const size = dimensions.safeParse(fieldsOf(req)).data;
    if (!size) return res.status(400).json({ error: 'Invalid terminal dimensions' });
    try {
      session.process?.resize(size.cols, size.rows);
      Object.assign(session, size);
      res.json({ success: true, ...size });
    } catch (error) { res.status(500).json({ error: failure(error, 'Failed to resize terminal').error }); }
  });
  app.post('/api/terminal/:sessionId/appearance', (req: Request, res) => {
    const session = sessions.get(req.params.sessionId ?? '');
    if (!session) return res.status(404).json(missing);
    restyle(session, fieldsOf(req));
    res.json({ success: true });
  });
  app.post('/api/terminal/:sessionId/restart', async (req: Request, res) => {
    const session = sessions.get(req.params.sessionId ?? '');
    if (!session) return res.status(404).json(missing);
    if (session.mode === 'command') return res.status(400).json({ error: 'Command-mode terminal sessions cannot be restarted' });
    const body = fieldsOf(req);
    const run = (restarting.get(session.id) ?? Promise.resolve()).then(() => restart(session, body));
    const settled = run.then(ignore, ignore);
    restarting.set(session.id, settled);
    try { res.json(await run); }
    catch (error) { res.status(400).json(failure(error, 'Failed to restart terminal')); }
    finally { if (restarting.get(session.id) === settled) restarting.delete(session.id); }
  });
  app.delete('/api/terminal/:sessionId', async (req, res) => {
    if (await closeTerminal(req.params.sessionId)) res.json({ success: true });
    else res.status(404).json(missing);
  });
  app.post('/api/terminal/force-kill', (req: Request, res) => {
    const { sessionId, cwd } = fieldsOf(req);
    const matches = [...sessions.values()].filter(session => sessionId ? session.id === sessionId : !cwd || session.cwd === cwd);
    for (const session of matches) {
      flush(session);
      drop(session, 'KILLED', 'Terminal was killed');
      void terminate(session.process, true);
    }
    res.json({ success: true, killedCount: matches.length, killedSessionIds: matches.map(session => session.id) });
    if (matches.length) changed();
  });
  const sweep = setInterval(() => {
    for (const session of sessions.values()) {
      const watched = [...connections].some(({ attached }) => attached.has(session.id));
      const working = session.status === 'running' && 'agentSessionId' in session.purpose;
      if (watched || working || Date.now() - session.lastActivity <= 30 * 60000) continue;
      drop(session, 'IDLE_TIMEOUT', 'Terminal expired after being idle');
      void terminate(session.process, true);
      changed();
    }
  }, 5 * 60000);

  async function stop(limitMs?: number) {
    server.off('upgrade', upgrade);
    clearInterval(sweep);
    for (const session of sessions.values()) { session.retired = true; discard(session); }
    for (const client of sockets?.clients ?? []) client.terminate();
    for (const pending of creating.values()) pending.cancelled = true;
    await Promise.allSettled([...[...creating.values()].map(pending => pending.ready), ...restarting.values()]);
    const running = [...sessions.values()].flatMap(({ process: pty, shellExecutable }) => pty ? [{ process: pty, shellExecutable }] : []);
    const had = sessions.size > 0;
    sessions.clear();
    if (had) changed();
    await shutdownProcesses(running, { limitMs });
    await Promise.allSettled(terminations);
    const closing = sockets;
    if (!closing) return;
    for (const client of closing.clients ?? []) client.terminate();
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([new Promise<void>(done => { closing.close(() => done()); }), new Promise<void>(done => { timer = setTimeout(done, 1000); })]);
    clearTimeout(timer);
    sockets = null;
  }
  return {
    listTerminals, closeTerminal,
    shutdown: limitMs => stopping ??= stop(limitMs),
    createSession: async (fields, agentSessionId) => (await create(fields, agentSessionId)).id,
    readTerminal(id, { maxBytes = 32768 } = {}) {
      const session = sessions.get(id);
      if (!session) return null;
      const limit = Math.min(Number.isFinite(maxBytes) && maxBytes >= 1 ? Math.floor(maxBytes) : 32768, 262144);
      const bytes = Buffer.from(terminalPlainText(session.history.toString()));
      let from = Math.max(bytes.length - limit, 0);
      const cut = from > 0;
      while (cut && ((bytes[from] ?? 0) & 0xc0) === 0x80) from++;
      let text = bytes.toString('utf8', from);
      const newline = cut && bytes[from - 1] !== 10 ? text.indexOf('\n') : -1;
      if (newline >= 0 && newline + 1 < text.length) text = text.slice(newline + 1);
      const { exitCode, signal, history } = session;
      return { ...describe(session), exitCode, signal, text, truncated: cut || history.truncated, retainedBytes: history.bytes };
    },
  };
};
