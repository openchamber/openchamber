import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { binding } from '../native.js';
import { requireExternalTunnel } from '../tunnel-policy.js';
import { interruptTunnelProcess } from './tunnel-process-contracts.js';
import { createExecutableSearchEnv, resolveExecutableLaunchTarget } from './tunnels/executable-search.js';
import { TUNNEL_MODE_FUNNEL, TunnelServiceError } from './tunnels/types.js';
import type * as API from '../../contracts/lib/tailscale-tunnel.js';

const app = '/Applications/Tailscale.app/Contents/MacOS/Tailscale';
const status = binding<(stdout: string, output: string) => ReturnType<typeof API.checkTailscaleRunning>>('tunnel.tailStatus');
export const readTailscaleOutput: typeof API.readTailscaleOutput = binding<typeof API.readTailscaleOutput>('tunnel.tailOutput');
export const resolveTailscaleTarget: typeof API.resolveTailscaleTarget = ({
  platform = process.platform, env = process.env, existsSync = fs.existsSync,
} = {}) => {
  const target = platform === 'darwin' && existsSync(app)
    ? { command: app, env: createExecutableSearchEnv({ platform, env }) }
    : resolveExecutableLaunchTarget('tailscale', { platform, env });
  return target ? { command: target.command, env: { ...target.env, TAILSCALE_BE_CLI: '1' } } : null;
};
function run({ target, spawnSyncImpl = spawnSync }: Parameters<typeof API.checkTailscaleRunning>[0], args: string[]) {
  const { status, stdout, stderr } = spawnSyncImpl(target.command, args, {
    env: target.env, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000,
  });
  return { status, stdout, output: `${stdout || ''}${stderr || ''}`.trim() };
}
export const checkTailscaleAvailable: typeof API.checkTailscaleAvailable = ({
  target = resolveTailscaleTarget(), spawnSyncImpl = spawnSync,
} = {}) => {
  if (!target) return { available: false, path: null, version: null };
  const result = run({ target, spawnSyncImpl }, ['version']);
  const available = result.status === 0;
  return { available, path: target.command, version: available ? result.output.split('\n')[0] || null : null };
};
export const checkTailscaleRunning: typeof API.checkTailscaleRunning = options => {
  const result = run(options, ['status', '--json']);
  return status(result.stdout, result.output);
};
export const startTailscaleTunnel: typeof API.startTailscaleTunnel = async ({
  port, mode, httpsPort, target, spawnImpl = spawn, startupTimeoutMs = 30000,
}) => {
  requireExternalTunnel();
  const child = spawnImpl(target.command, [mode, `--https=${httpsPort}`, `http://127.0.0.1:${port}`], {
    env: target.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let url: string | null = null;
  let output = '';
  function stop() {
    url = null;
    interruptTunnelProcess(child);
  }
  function detail() {
    const last = output.trim().split('\n').at(-1)?.trim();
    return last ? `: ${last}` : '';
  }
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const timeout = setTimeout(() => {
      finish(new Error(`Tailscale ${mode} gave no address within ${startupTimeoutMs / 1000} seconds${detail()}`));
    }, startupTimeoutMs);
    function finish(error?: Error) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (!error) return resolve();
      stop();
      reject(error);
    }
    function read(chunk: Buffer | string) {
      output = (output + chunk).slice(-8192);
      if (/serve config denied/i.test(output)) {
        return finish(new Error('Tailscale does not let this user share ports. Run: sudo tailscale set --operator=$USER'));
      }
      const { publicUrl, approvalUrl } = readTailscaleOutput(output);
      if (approvalUrl) {
        const feature = mode === TUNNEL_MODE_FUNNEL ? 'Funnel' : 'HTTPS';
        return finish(new TunnelServiceError('approval_required',
          `Turn on ${feature} for your tailnet at ${approvalUrl}, then start the tunnel again.`, { approvalUrl }));
      }
      if (publicUrl) {
        url = publicUrl;
        finish();
      }
    }
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('error', error => finish(new Error(`Could not run Tailscale: ${error.message}`)));
    child.once('exit', () => {
      url = null;
      finish(new Error(`Tailscale ${mode} stopped before it was ready${detail()}`));
    });
  });
  return { mode, httpsPort, stop, getPublicUrl: () => url };
};
