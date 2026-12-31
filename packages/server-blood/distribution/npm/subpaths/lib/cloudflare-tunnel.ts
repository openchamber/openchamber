import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { extname, join } from 'node:path';
import yaml from 'yaml';
import { z } from 'zod';
import { binding } from '../native.js';
import { isString } from './shared/guards.js';
import { checkTunnelApiReachability, interruptTunnelProcess } from './tunnel-process-contracts.js';
import { createExecutableSearchEnv, resolveExecutableLaunchTarget } from './tunnels/executable-search.js';
import type * as API from '../../contracts/lib/cloudflare-tunnel.js';

const fileProblem = binding<(stat: fs.Stats | null, extension: string) => string | null>('account.cloudFile');
const fromRules = binding<(rules: unknown[], normalize: typeof API.normalizeCloudflareTunnelHostname) => string | null>('account.cloudHost');
const output = binding<(lines: string[], ready: RegExp, fatal: RegExp) => true | string | null>('account.cloudOutput');
const rules = z.object({ ingress: z.array(z.unknown()) });
const ready = /registered tunnel connection|connection[^\n]*registered|starting metrics server|connected to edge/i;
const fatal = /error parsing.*config|failed to .*config|invalid token|unauthorized|credentials file .* not found|provided tunnel credentials are invalid/i;
const trim = (value?: string | null) => isString(value) ? value.trim() : '';
export const normalizeCloudflareTunnelHostname: typeof API.normalizeCloudflareTunnelHostname = value => {
  const raw = trim(value);
  if (!raw) return null;
  try {
    const host = new URL(raw.includes('://') ? raw : `https://${raw}`).hostname.trim().toLowerCase();
    return host && !host.includes('*') ? host : null;
  } catch { return null; }
};
export const checkCloudflareApiReachability = () => checkTunnelApiReachability('https://api.trycloudflare.com/');
export const checkCloudflaredAvailable: typeof API.checkCloudflaredAvailable = async () => {
  const target = resolveExecutableLaunchTarget('cloudflared');
  const missing = { available: false, path: null, version: null } as const;
  if (!target) return missing;
  try {
    const result = spawnSync(target.command, ['--version'], { encoding: 'utf8', windowsHide: true, env: target.env });
    return result.status === 0 ? { available: true, path: target.command, version: result.stdout.trim() } : missing;
  } catch { return missing; }
};
function readConfig(file: string, label: string) {
  let stat;
  try { stat = fs.statSync(file); } catch { stat = null; }
  const error = fileProblem(stat, extname(file).toLowerCase());
  if (error) throw new Error(`${label} ${error}`);
  try { fs.accessSync(file, fs.constants.R_OK); }
  catch { throw new Error(`${label} file is not readable. Check file permissions and try again.`); }
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch { throw new Error('Could not read the managed local tunnel config file. Check that the file exists and is accessible.'); }
  let data;
  try { data = rules.safeParse(yaml.parse(raw)).data; }
  catch { throw new Error('Managed local tunnel config is invalid. Use a valid cloudflared YAML/JSON config file.'); }
  return fromRules(data?.ingress ?? [], normalizeCloudflareTunnelHostname);
}
const noHostname = 'Managed local tunnel hostname is required (set --hostname or include ingress hostname in config).';
export const inspectManagedLocalCloudflareConfig: typeof API.inspectManagedLocalCloudflareConfig = ({ configPath, hostname } = {}) => {
  const file = trim(configPath);
  const effectiveConfigPath = file || join(os.homedir(), '.cloudflared', 'config.yml');
  try {
    const fromFile = readConfig(effectiveConfigPath, file ? 'Managed local tunnel config' : 'Managed local tunnel default config');
    const resolvedHostname = normalizeCloudflareTunnelHostname(hostname) ?? fromFile;
    if (!resolvedHostname) throw new Error(noHostname);
    return { ok: true, effectiveConfigPath, resolvedHostname, error: null };
  } catch (error) {
    return { ok: false, effectiveConfigPath, resolvedHostname: null, error: error instanceof Error ? error.message : String(error) };
  }
};
async function binary() {
  const info = await checkCloudflaredAvailable();
  if (info.available) return info;
  console.log(`
╔══════════════════════════════════════════════════════════════════╗
║  Cloudflare tunnel requires 'cloudflared' to be installed        ║
╚══════════════════════════════════════════════════════════════════╝

Install instructions for your platform:

  macOS:    brew install cloudflared
  Windows:  winget install --id Cloudflare.cloudflared
  Linux:    Download from https://github.com/cloudflare/cloudflared/releases

Or visit: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/
`);
  throw new Error('cloudflared is not installed');
}
function cleanup(dir?: string) {
  if (!dir) return;
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { return; }
}
async function launch(command: string, args: string[], mode: 'quick' | 'managed-local' | 'managed-remote', url: string, dir?: string) {
  const quick = mode === 'quick';
  const env: NodeJS.ProcessEnv = createExecutableSearchEnv();
  if (quick) env.HOME = dir;
  env.CF_TELEMETRY_DISABLE = '1';
  const child = spawn(command, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], killSignal: 'SIGINT' });
  const label = `${mode} tunnel`;
  let sawOutput = false;
  const result = Promise.withResolvers<void>();
  const timeout = setTimeout(() => result.reject(new Error(quick ? 'Tunnel URL not received within 30 seconds'
    : `Timed out waiting for cloudflared to initialize ${label}. Check your tunnel config and credentials.`)), quick ? 30000 : 20000);
  const check = quick ? setInterval(() => { if (url) result.resolve(); }, 100)
    : setTimeout(() => { if (sawOutput) result.resolve(); }, 6000);
  function inspect(chunk: Buffer) {
    const text = chunk.toString();
    if (quick) {
      url ||= text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i)?.[0] ?? '';
      return;
    }
    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    sawOutput ||= lines.length > 0;
    const status = output(lines, ready, fatal);
    if (status === true) result.resolve();
    else if (status) result.reject(new Error(`Cloudflared failed to start ${label}: ${status}`));
  }
  child.stdout.on('data', inspect);
  child.stderr.on('data', (data: Buffer) => process.stderr.write(data.toString()));
  child.stderr.on('data', inspect);
  child.on('error', error => {
    console.error(`Cloudflared error: ${error.message}`);
    cleanup(dir);
    result.reject(error);
  });
  child.once('exit', code => {
    cleanup(dir);
    result.reject(new Error(quick ? `Cloudflared exited with code ${code ?? 'unknown'}`
      : `Cloudflared exited while starting ${label} (code ${code ?? 'unknown'})`));
  });
  function stop() {
    interruptTunnelProcess(child);
    if (!quick) cleanup(dir);
  }
  try { await result.promise; }
  catch (error) { stop(); cleanup(dir); throw error; }
  finally {
    clearTimeout(timeout);
    clearInterval(check);
    child.stdout.off('data', inspect);
    child.stderr.off('data', inspect);
    child.stdout.resume();
  }
  return { mode, stop, getPublicUrl: () => url };
}
export const startCloudflareQuickTunnel: typeof API.startCloudflareQuickTunnel = async ({ originUrl }) => {
  const info = await binary();
  console.log(`Using cloudflared: ${info.path} (${info.version})`);
  return launch(info.path, ['tunnel', '--url', originUrl], 'quick', '', fs.mkdtempSync(join(os.tmpdir(), 'openchamber-cf-')));
};
export const startCloudflareManagedLocalTunnel: typeof API.startCloudflareManagedLocalTunnel = async options => {
  const info = await binary();
  const { effectiveConfigPath, resolvedHostname, error } = inspectManagedLocalCloudflareConfig(options);
  if (error !== null) throw new Error(error === noHostname ?
    'Managed local tunnel hostname is required (use --tunnel-hostname or add an ingress hostname to the cloudflared config)' : error);
  const args = trim(options.configPath) ? ['tunnel', '--config', effectiveConfigPath, 'run'] : ['tunnel', 'run'];
  const controller = await launch(info.path, args, 'managed-local', `https://${resolvedHostname}`);
  return { ...controller, getResolvedHostname: () => resolvedHostname, getEffectiveConfigPath: () => effectiveConfigPath };
};
export const startCloudflareManagedRemoteTunnel: typeof API.startCloudflareManagedRemoteTunnel = async ({ hostname, token, tokenFilePath }) => {
  const info = await binary();
  const value = trim(token);
  const host = trim(hostname).toLowerCase();
  if (!value) throw new Error('Managed remote tunnel token is required');
  if (!host) throw new Error('Managed remote tunnel hostname is required');
  const external = isString(tokenFilePath) && tokenFilePath;
  const dir = external ? undefined : fs.mkdtempSync(join(os.tmpdir(), 'openchamber-cf-token-'));
  try {
    const file = external || join(dir!, 'token');
    if (dir) fs.writeFileSync(file, value, { mode: 0o600 });
    return await launch(info.path, ['tunnel', 'run', '--token-file', file], 'managed-remote', `https://${host}`, dir);
  } catch (error) { cleanup(dir); throw error; }
};
export function printTunnelWarning() {
  console.log(`
⚠️  Quick Tunnel Limitations:

   • Provider limits may apply
   • URLs are temporary and will expire when the tunnel stops
   • Password protection is required for tunnel access

   For production use, set up a persistent provider tunnel or static domain.
`);
}
