import type { ChildProcess } from 'node:child_process';
import { isString } from './lib/shared/object-guards.js';
import { binding } from './native.js';
import type * as API from '../contracts/lib/opencode/lifecycle.js';

type Process = API.ManagedOpenCodeProcess;
type Health = API.OpenCodeHealthResult;
type State = Pick<API.OpenCodeLifecycleState, 'lastManagedOpenCodeProcess'>;
type Journal = Pick<NonNullable<API.OpenCodeLifecycleDependencies['diagnosticJournal']>, 'record'>;

const unsupported = binding<(version?: string) => string | null>('life.version');
const probeFailure = binding<(cause: unknown, redact: typeof sanitize) => API.OpenCodeHealthFailure>('life.failure');

const secretName = String.raw`(?:token|api[_-]?key|password|secret|authorization|credential|private[_-]?key)`;
const around = '[a-z0-9_.-]{0,80}';
const redactions: [RegExp, string][] = [
  [/(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, '$1[redacted]@'],
  [/\b(Bearer)\s+[^\s,;]+/gi, '$1 [redacted]'],
  [new RegExp(String.raw`(^|[\s,{[])((?:"|')?${around}authorization${around}(?:"|')?\s*[:=]\s*(?:"|')?(?:basic|bearer|token)\s+)[^\s,;"']+`, 'gim'), '$1$2[redacted]'],
  [new RegExp(String.raw`([?&][^=&#\s]*${secretName}[^=&#\s]*=)[^&#\s]+`, 'gi'), '$1[redacted]'],
  [new RegExp(String.raw`(^|[\s,{[])((?:"|')?${around}${secretName}${around}(?:"|')?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;]+)`, 'gim'), '$1$2[redacted]'],
];
export const sanitize = (value: string) => redactions.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), value);
export const stderrTail = (value: string) => {
  const bytes = Buffer.from(value);
  return bytes.byteLength <= 32768 ? value : bytes.subarray(-32768).toString();
};

const readyUrl = (output: string) => {
  for (const line of output.split('\n')) {
    const match = /server listening on\s+(https?:\/\/\S+)/.exec(line) ?? /^\s*\{"url":"(https?:\/\/[^"\s]+)"\}\s*$/.exec(line);
    if (match) return match[1];
  }
  return undefined;
};
const captured = (stdout: string, stderr: string) => [
  stdout.trim() && `stdout:\n${stdout.trim()}`, stderr.trim() && `stderr:\n${stderr.trim()}`,
].filter(Boolean).join('\n\n') || 'No stdout/stderr captured';

function exitReport(binary: string, code: number | null, signal: NodeJS.Signals | null, output: string) {
  const hint = process.platform === 'darwin' && /\/OpenCode\.app\/Contents\/MacOS\/(?:OpenCode|opencode-cli)$/i.test(binary)
    ? ' The configured binary appears to point at the macOS desktop app bundle; OpenChamber needs the standalone opencode CLI.' : '';
  return `OpenCode process exited before serving with ${signal ? `signal ${signal}` : `code ${code}`}. Binary used: ${binary}.${hint} ${output}`;
}

export function untilServing(child: ChildProcess, binary: string, timeout: number, serving: () => void) {
  return new Promise<string | undefined>((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    const onStdout = (chunk: Buffer) => {
      stdout += chunk.toString();
      const url = readyUrl(stdout);
      if (!url) return;
      serving();
      detach();
      resolve(url);
    };
    const onStderr = (chunk: Buffer) => { stderr += chunk.toString(); };
    const fail = (error: Error) => { detach(); reject(error); };
    const onExit = (code: number | null, signal: NodeJS.Signals | null) =>
      fail(new Error(exitReport(binary, code, signal, captured(stdout, stderr))));
    const timer = setTimeout(() => fail(new Error(`Timeout waiting for OpenCode to start after ${timeout}ms`)), timeout);
    function detach() {
      clearTimeout(timer);
      child.stdout?.off('data', onStdout);
      child.stderr?.off('data', onStderr);
      child.off('exit', onExit);
      child.off('error', fail);
    }
    child.stdout?.on('data', onStdout);
    child.stderr?.on('data', onStderr);
    child.on('exit', onExit);
    child.on('error', fail);
  });
}

export function trackProcess(
  child: ChildProcess, launch: ReturnType<NonNullable<Process['readLaunch']>>, state: State, journal: Journal, stop: () => Promise<void>,
) {
  let tail = '';
  let code: number | null = null;
  let signal: NodeJS.Signals | null = null;
  let closing: Promise<void> | undefined;
  let recorded = false;
  const exitCode = () => code ?? child.exitCode;
  const signalCode = () => signal ?? child.signalCode;
  const output = () => stderrTail(sanitize(tail));
  const onExit = (nextCode: number | null, nextSignal: NodeJS.Signals | null) => {
    code = nextCode ?? code;
    signal = nextSignal ?? signal;
    state.lastManagedOpenCodeProcess = {
      pid: child.pid || null, exitCode: exitCode() ?? null, signalCode: signalCode() ?? null, stderrTail: output(),
    };
    if (!recorded) journal.record('managed process exited');
    recorded = true;
  };
  child.on('exit', onExit);
  child.on('close', onExit);
  const server: Process = {
    readLaunch: () => launch, url: null, pid: child.pid || null,
    get exitCode() { return exitCode(); },
    get signalCode() { return signalCode(); },
    get stderrTail() { return output(); },
    close: () => closing ??= stop(),
  };
  const keepErrors = () => {
    child.stderr?.on('data', (chunk: Buffer) => { tail = stderrTail(tail + chunk.toString()); });
  };
  return { server, keepErrors };
}

export async function readHealth(url: () => string, headers: () => Record<string, string>, timeout: number): Promise<Health> {
  const invalid = (detail: string): Health => ({ healthy: false, failure: { class: 'invalid_response', detail } });
  try {
    const response = await fetch(url(), {
      method: 'GET', headers: { Accept: 'application/json', ...headers() }, signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) return invalid(response.status === 404
      ? 'OpenChamber requires OpenCode 2.x: this server has no /api/info, which every 2.x server serves.'
      : `Info endpoint returned HTTP ${response.status ?? 'unknown'}`);
    let body: unknown;
    try { body = await response.json(); } catch { return invalid('Info endpoint returned invalid JSON'); }
    const { version } = Object(body);
    const problem = unsupported(isString(version) ? version : undefined);
    return problem === null ? { healthy: true, failure: null } : invalid(problem);
  } catch (error) {
    return { healthy: false, failure: probeFailure(error, sanitize) };
  }
}
