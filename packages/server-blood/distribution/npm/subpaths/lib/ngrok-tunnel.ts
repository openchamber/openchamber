import { spawn, spawnSync } from 'node:child_process';
import { binding } from '../native.js';
import { requireExternalTunnel } from '../tunnel-policy.js';
import { checkTunnelApiReachability, interruptTunnelProcess } from './tunnel-process-contracts.js';
import { resolveExecutableLaunchTarget, createExecutableSearchEnv } from './tunnels/executable-search.js';
import { getTunnelDependencyInstallInfo } from './tunnels/install-help.js';
import { TUNNEL_PROVIDER_NGROK } from './tunnels/types.js';
import type * as API from '../../contracts/lib/ngrok-tunnel.js';

const install = () => getTunnelDependencyInstallInfo(TUNNEL_PROVIDER_NGROK).message;
const help = 'Run: ngrok config add-authtoken <your-ngrok-token>';
export const extractNgrokPublicUrlFromText: typeof API.extractNgrokPublicUrlFromText =
  binding<typeof API.extractNgrokPublicUrlFromText>('tunnel.ngrokOutput');
export const summarizeNgrokOutput: typeof API.summarizeNgrokOutput = binding<typeof API.summarizeNgrokOutput>('tunnel.ngrokSummary');
export const ngrokPublicUrlFor: typeof API.ngrokPublicUrlFor = binding<typeof API.ngrokPublicUrlFor>('tunnel.ngrokPort');
export const checkNgrokApiReachability: typeof API.checkNgrokApiReachability = () => checkTunnelApiReachability('https://api.ngrok.com/');
function run(target: { command: string; env: NodeJS.ProcessEnv }, args: string[]) {
  return spawnSync(target.command, args, {
    windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], encoding: 'utf8', env: target.env,
  });
}
export const checkNgrokAvailable: typeof API.checkNgrokAvailable = async () => {
  const target = resolveExecutableLaunchTarget('ngrok');
  const unavailable = { available: false as const, path: null, version: null };
  if (!target) return unavailable;
  try {
    const result = run(target, ['version']);
    if (result.status !== 0) return unavailable;
    return { available: true, path: target.command, version: result.stdout.trim() || result.stderr.trim() };
  } catch { return unavailable; }
};
export const checkNgrokAuthtokenConfigured: typeof API.checkNgrokAuthtokenConfigured = async (path = null) => {
  if (process.env.NGROK_AUTHTOKEN?.trim()) return { configured: true, detail: 'NGROK_AUTHTOKEN is set.' };
  const target = path ? { command: path, env: createExecutableSearchEnv() } : resolveExecutableLaunchTarget('ngrok');
  if (!target) return { configured: false, detail: install() };
  try {
    const { stdout, stderr, status } = run(target, ['config', 'check']);
    const configured = status === 0;
    return { configured, detail: `${stdout || ''}${stderr || ''}`.trim() || (configured ? 'ngrok config is valid.' : help) };
  } catch (error) {
    return { configured: false, detail: error instanceof Error ? error.message : String(error) };
  }
};
async function localAddress(port: number) {
  try {
    const response = await fetch('http://127.0.0.1:4040/api/tunnels', { method: 'GET' });
    if (!response.ok) return null;
    const payload: { tunnels?: Parameters<typeof ngrokPublicUrlFor>[0] } = await response.json();
    return ngrokPublicUrlFor(payload?.tunnels ?? [], port);
  } catch { return null; }
}
export const startNgrokQuickTunnel: typeof API.startNgrokQuickTunnel = async ({ port }) => {
  requireExternalTunnel();
  const target = await checkNgrokAvailable();
  if (!target.available) throw new Error(install());
  const auth = await checkNgrokAuthtokenConfigured(target.path);
  if (!auth.configured) throw new Error(`ngrok authtoken is not configured. ${auth.detail || help}`);
  if (!port) throw new Error('A local port is required to start an ngrok tunnel');
  requireExternalTunnel();
  const child = spawn(target.path, ['http', '--log=stdout', '--log-format=json', `127.0.0.1:${port}`], {
    env: createExecutableSearchEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, killSignal: 'SIGINT',
  });
  let url: string | null = null;
  const logs: string[] = [];
  function capture(chunk: Buffer) {
    const text = chunk.toString('utf8');
    url = extractNgrokPublicUrlFromText(text) ?? url;
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) logs.push(trimmed);
      if (logs.length > 200) logs.shift();
    }
    return text;
  }
  child.stdout.on('data', capture);
  child.stderr.on('data', chunk => process.stderr.write(capture(chunk)));
  const stop = () => interruptTunnelProcess(child);
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    function finish(error?: Error) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      clearInterval(poll);
      child.off('error', failed);
      child.off('exit', exited);
      if (error) reject(error);
      else resolve();
    }
    function diagnostic(message: string) {
      const detail = summarizeNgrokOutput(logs);
      finish(new Error(detail ? `${message}: ${detail}` : message));
    }
    const failed = (error: Error) => finish(new Error(`Ngrok failed to start: ${error.message}`));
    const exited = (code: number | null) => diagnostic(`Ngrok exited while starting (code ${code ?? 'unknown'})`);
    const timeout = setTimeout(() => {
      stop();
      diagnostic('Ngrok tunnel URL not received within 30 seconds');
    }, 30000);
    const poll = setInterval(async () => {
      const found = url ?? await localAddress(port);
      url ??= found;
      if (url) finish();
    }, 250);
    child.once('error', failed);
    child.once('exit', exited);
  });
  return { mode: 'quick', stop, getPublicUrl: () => url };
};
