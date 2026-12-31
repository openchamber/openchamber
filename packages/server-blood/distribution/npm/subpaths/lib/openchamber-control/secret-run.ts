import { binding } from '../../native.js';
import { cardKey } from '../../control-cards.js';
import { isSecretName, MAX_SECRET_VALUE_LENGTH } from '../environment/variables.js';
import { runCommand } from '../spaces/run-command.js';
import { stripUiPasswordEnv } from '../ui-auth/password-env.js';
import { OpenChamberControlError, controlErrorFields } from './error.js';
import type * as API from '../../../contracts/lib/openchamber-control/secret-run.js';
export type * from '../../../contracts/lib/openchamber-control/secret-run.js';

export const SECRET_RUN_MAX_INPUTS = 8;
export const SECRET_RUN_MAX_LABEL_LENGTH = 120;
export const SECRET_RUN_MAX_PLACEHOLDER_LENGTH = 80;
export const SECRET_RUN_DEFAULT_TIMEOUT_MS = 120000;
export const SECRET_RUN_MAX_TIMEOUT_MS = 600000;
export const SECRET_LEASE_MS = 600000;
export const secretRunCommandLine = binding<typeof API.secretRunCommandLine>('control.line');
export const secretRunCommand = binding<typeof API.secretRunCommand>('control.command');
export const redactSecrets = binding<typeof API.redactSecrets>('control.redact');

type Lease = { value: string; timer: NodeJS.Timeout; expires: number };
export const createSecretLeases: typeof API.createSecretLeases = ({ now = Date.now, leaseMs = SECRET_LEASE_MS } = {}) => {
  const active = new Map<string, Lease>();
  const clear = (key: string) => {
    const lease = active.get(key);
    if (lease) clearTimeout(lease.timer);
    active.delete(key);
  };
  return {
    read(session, env) {
      const key = cardKey(session, env);
      const lease = active.get(key);
      if (!lease) return null;
      if (lease.expires > now()) return lease.value;
      clear(key);
      return null;
    },
    keep(session, env, value) {
      const key = cardKey(session, env);
      clear(key);
      const timer = setTimeout(() => active.delete(key), leaseMs);
      timer.unref?.();
      active.set(key, { value, timer, expires: now() + leaseMs });
    },
    forget(session) {
      const before = active.size;
      for (const key of active.keys()) if (key.startsWith(cardKey(session, ''))) clear(key);
      return before - active.size;
    },
  };
};

type Runs = ReturnType<typeof API.createSecretRuns>;
type Leases = ReturnType<typeof API.createSecretLeases>;
type Stored = API.StoredSecrets | null;
type Values = Record<string, string>;
type Submission = { values: Values; save: string[]; remember: string[]; saveGlobally: string[] };
type Request = { program: string; args: string[]; timeoutMs: number; inputs: { env: string; label: string }[];
  sessionId: string; callId: string; directory: string };
type Slot = { kind: 'run' | 'forget'; fields: string[]; savedValues: Values; savedScopes: Record<string, 'global' | 'project'>;
  projectId: string | null; values: Values; title: string; names: string[]; submission?: Submission };
type Output = Pick<API.SecretRunResult, 'answer' | 'stdout' | 'stderr' | 'error' | 'truncated'>;
const normalize = binding<(error: typeof OpenChamberControlError, input: API.SecretRunInput, context: API.SecretRunContext,
  valid: typeof isSecretName) => Request>('control.normalize');
const prepare = binding<(request: Request | null, stored: Stored, leases: Leases) => Slot>('control.slot');
const describe = binding<(slot?: Slot) => ReturnType<Runs['fieldsFor']>>('control.describe');
const submission = binding<(error: typeof OpenChamberControlError, slot: Slot | undefined, input: Parameters<Runs['submit']>[2],
  limit: number) => Submission>('control.submit');
const needsRead = binding<(slot: Slot, answer: Submission) => boolean>('control.confirm');
const confirm = binding<(slot: Slot, answer: Submission, current: Stored) => API.SecretRunResult | null>('control.confirm');
const finish = binding<(slot: Slot, request: Request, output: Output, failed: string[], answer: Submission, leases: Leases) => API.SecretRunResult>('control.finish');
const cap = 1024 * 1024;
function shown(raw: string, values: Values) {
  const cutAtStart = Buffer.byteLength(raw) >= cap - 3;
  const text = redactSecrets(cutAtStart ? raw.replace(/^\uFFFD+/, '') : raw, values, { cutAtStart });
  return { text: text.slice(-32000), truncated: cutAtStart || text.length > 32000 };
}
async function run(request: Request, values: Values, signal: AbortSignal | undefined): Promise<Output> {
  const env = { ...process.env };
  stripUiPasswordEnv(env);
  try {
    const result = await runCommand(request.program, request.args, {
      cwd: request.directory, env: { ...env, ...values }, timeoutMs: request.timeoutMs, signal,
      killTree: true, keepTail: true, maxOutputBytes: cap,
    });
    const stdout = shown(result.stdout, values);
    const stderr = shown(result.stderr, values);
    const data: Output = { answer: { status: 'ran', outcome: 'exited', exitCode: result.code }, stdout: stdout.text, stderr: stderr.text };
    if (stdout.truncated || stderr.truncated) data.truncated = { stdout: stdout.truncated, stderr: stderr.truncated };
    return data;
  } catch (error) {
    if (signal?.aborted) throw new OpenChamberControlError('The call stopped while the command was running, and the command was stopped', 499);
    const code = controlErrorFields(error)?.code;
    const outcome = code === 'command_timeout' ? 'timeout' : code === 'command_spawn_failed' ? 'not-started' : 'killed';
    return { answer: { status: 'ran', outcome, exitCode: null }, stdout: '', stderr: '',
      error: redactSecrets(error instanceof Error ? error.message : String(error), values) };
  }
}

export const createSecretRuns: typeof API.createSecretRuns = ({ waits, hasUnreadChat, leases = createSecretLeases(), saved }) => {
  const pending = new Map<string, Slot>();
  const read = async (directory: string) => {
    try { return await saved?.read(directory) ?? null; }
    catch { return null; }
  };
  async function ask(slot: Slot, sessionId: string, callId: string, directory: string, signal: AbortSignal | undefined) {
    const key = cardKey(sessionId, callId);
    pending.set(key, slot);
    try {
      const response = await waits.wait({ sessionId, callId, directory, signal, title: slot.title });
      if (response.summary !== 'submitted' || !slot.submission) return null;
      if (signal?.aborted) throw new OpenChamberControlError('The card stopped waiting before the user answered', 499);
      return slot.submission;
    } finally { pending.delete(key); }
  }
  return {
    fieldsFor: (session, call) => describe(pending.get(cardKey(session, call))),
    submit(session, call, input, settle) {
      const slot = pending.get(cardKey(session, call));
      const reply = submission(OpenChamberControlError, slot, input, MAX_SECRET_VALUE_LENGTH);
      if (slot) slot.submission = reply;
      settle(session, call, 'submitted', null);
      return { status: 'submitted' };
    },
    async execute(input, context) {
      const request = normalize(OpenChamberControlError, input, context, isSecretName);
      const { sessionId, callId, directory } = request;
      const slot = prepare(request, await read(directory), leases);
      if (await hasUnreadChat(sessionId)) return {
        answer: { answered: false, reason: 'chat-sent-earlier' },
        note: 'The card did not wait and the command did not run: the user had already written in the chat before it appeared, and that message follows this result. Continue from that message; call again only if it still fits.',
      };
      let answer: Submission = { values: {}, save: [], remember: [], saveGlobally: [] };
      if (slot.names.length) {
        const reply = await ask(slot, sessionId, callId, directory, context.signal);
        if (!reply) return { answer: { status: 'declined' },
          note: 'The user declined to give the secrets, so the command did not run. Continue without it or say what it blocks; ask again only if they want to.' };
        const failure = confirm(slot, reply, needsRead(slot, reply) ? await read(directory) : null);
        if (failure) return failure;
        answer = reply;
      }
      const retained = (env: string) => {
        const value = slot.values[env];
        if (value === undefined) throw new TypeError(`Missing submitted secret: ${env}`);
        return value;
      };
      for (const env of answer.remember) leases.keep(sessionId, env, retained(env));
      const failed: string[] = [];
      for (const scope of ['project', 'global'] as const) {
        const names = scope === 'project' ? answer.save : answer.saveGlobally;
        if (!saved || !names.length) continue;
        try { await saved.write(scope, slot.projectId, Object.fromEntries(names.map(env => [env, retained(env)]))); }
        catch { failed.push(...names); }
      }
      return finish(slot, request, await run(request, slot.values, context.signal), failed, answer, leases);
    },
    async forgetSaved(session, call, env) {
      const slot = pending.get(cardKey(session, call));
      if (!slot) return null;
      if (slot.kind !== 'run') throw new OpenChamberControlError('This card forgets the saved secrets all together, not one by one', 400);
      if (slot.fields.includes(env)) return describe(slot);
      const value = Object.hasOwn(slot.savedValues, env) ? slot.savedValues[env] : undefined;
      const scope = slot.savedScopes[env];
      if (!saved || value === undefined || !scope) throw new OpenChamberControlError(`${env} is not saved for this card`, 400);
      delete slot.savedValues[env];
      slot.fields.push(env);
      const expected = { global: {}, project: {} };
      expected[scope] = { [env]: value };
      try { await saved.remove(slot.projectId, expected); }
      catch (error) {
        if (controlErrorFields(error)?.statusCode !== 409) {
          slot.fields = slot.fields.filter(name => name !== env);
          slot.savedValues[env] = value;
        }
        throw error;
      }
      return describe(slot);
    },
    async forget({ includeSaved = false }, { sessionId, callId, directory, signal }) {
      if (!sessionId) throw new OpenChamberControlError('secret.forget needs the calling session', 400);
      if (includeSaved && saved && !directory) throw new OpenChamberControlError('This session has no directory to find its project in', 400);
      const forgotten = leases.forget(sessionId);
      if (!includeSaved) return { forgotten };
      if (!saved || !directory) return { forgotten, forgottenSaved: [] };
      const stored = await saved.read(directory);
      const slot = prepare(null, stored, leases);
      if (!slot.names.length) return { forgotten, forgottenSaved: [] };
      if (!callId) throw new OpenChamberControlError('This connection cannot wait for the user to confirm', 400);
      if (await hasUnreadChat(sessionId)) return { forgotten, forgottenSaved: [], answer: { answered: false, reason: 'chat-sent-earlier' },
        note: 'The card did not wait and the saved secrets are kept: the user had already written in the chat before it appeared, and that message follows this result. Continue from that message.' };
      if (!await ask(slot, sessionId, callId, directory, signal)) return { forgotten, forgottenSaved: [],
        note: 'The user kept the saved secrets; the ones this chat remembered are forgotten. Ask to forget the saved ones again only if the user asks.' };
      await saved.remove(stored.projectId, { global: stored.global, project: stored.project });
      return { forgotten, forgottenSaved: slot.names };
    },
  };
};
