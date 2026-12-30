import { spawn } from 'node:child_process';

const SYSTEMD_RUN = 'systemd-run';
const PROBE_TIMEOUT_MS = 2_000;
const SCOPE_ARGS = ['--user', '--scope', '--quiet', '--collect', '--property=OOMPolicy=continue'];
const LITERAL_SCOPE_ARGS = [...SCOPE_ARGS, '--expand-environment=no'];
const LITERAL_PROBE = ['test', '-n', '${OPENCHAMBER_SCOPE_PROBE_UNSET}'];

const passesLiteralsInScope = (scopeArgs, env, signal) => new Promise((resolve) => {
  const probe = spawn(SYSTEMD_RUN, [...scopeArgs, '--', ...LITERAL_PROBE], { env, stdio: 'ignore', signal });
  probe.once('error', () => resolve(false));
  probe.once('exit', (code) => resolve(code === 0));
});

const findScopeArgs = async (env, timeoutMs) => {
  const deadline = AbortSignal.timeout(timeoutMs);
  for (const scopeArgs of [LITERAL_SCOPE_ARGS, SCOPE_ARGS]) {
    if (await passesLiteralsInScope(scopeArgs, env, deadline)) return scopeArgs;
    if (deadline.aborted) return null;
  }
  return null;
};

export const wrapInOwnScope = async ({ command, args, env }, platform = process.platform, probeTimeoutMs = PROBE_TIMEOUT_MS) => {
  const scopeArgs = platform === 'linux' ? await findScopeArgs(env, probeTimeoutMs) : null;
  if (!scopeArgs) return { command, args };
  return { command: SYSTEMD_RUN, args: [...scopeArgs, '--description=OpenChamber server', '--', command, ...args] };
};
