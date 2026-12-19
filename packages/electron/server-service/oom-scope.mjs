import { spawnSync } from 'node:child_process';

const SYSTEMD_RUN = 'systemd-run';
const PROBE_TIMEOUT_MS = 2_000;
const SCOPE_ARGS = ['--user', '--scope', '--quiet', '--collect', '--property=OOMPolicy=continue'];

const canStartScope = (env) => spawnSync(SYSTEMD_RUN, [...SCOPE_ARGS, '--', 'true'], {
  env,
  stdio: 'ignore',
  timeout: PROBE_TIMEOUT_MS,
}).status === 0;

export const wrapInOwnScope = ({ command, args, env }, platform = process.platform) => {
  if (platform !== 'linux' || !canStartScope(env)) return { command, args };
  return { command: SYSTEMD_RUN, args: [...SCOPE_ARGS, '--description=OpenChamber server', '--', command, ...args] };
};
