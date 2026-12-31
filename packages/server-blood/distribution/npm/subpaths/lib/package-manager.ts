import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { parseJsonFileText } from './shared/json-values.js';
import { isRecord } from './shared/object-guards.js';
import { getWebPackagePaths } from './web-package-paths.js';
import { detectPackageManagerInWorker, getCommandOutput, getSpawnSyncBaseOptions, spawnPackageManagerProbe } from './package-manager-probe.js';
import {
  getComparablePaths, getNpmGlobalNodeModulesRoot, getNpmPrefixArgs, quotePosixShellArg,
  resolveCustomNpmGlobalPrefix, sharesAnyPath,
} from './npm-install-prefix.js';
import { resolveNpmRegistryRequest } from './npm/npm-registry-config.js';
import { fetchWithOutboundProxy } from './outbound-proxy.js';
import { compareVersions } from './version-order.js';
import { binding } from '../native.js';
import type { PackageManagerDetection, ExecuteUpdateOptions, UpdateCheckOptions, UpdateCheckResult } from '../../contracts/lib/package-manager.js';
import type { JsonValue } from './shared/json-values.js';
import { fetchUpdateNotes } from './changelog/update-notes.js';
import { isUsageReportingAllowed } from './usage-reporting.js';
export { getNpmUpdatePermissionError } from './npm-update-permissions.js';

const userConfig = () => join(os.homedir(), '.config', 'openchamber');
const windows = process.platform === 'win32';
type ManagerProbes = {
  root: string; describe: typeof describe; owns: typeof owns; runtime: string;
  forced: string | undefined; agent: string | undefined; exec: string | undefined; invoked: string | undefined;
  available(pm: string): boolean; visible(pm: string): boolean;
};
const select = binding<(probes: ManagerProbes) => PackageManagerDetection>('other.detectManager');
const normalize = binding<(version: string) => string>('other.targetVersion');
const commandLine = binding<(pm: string, command: string, version: string, flags: string) => string>('other.updateCommand');
const name = '@openchamber/web';
const root = getWebPackagePaths().root;
let cached: PackageManagerDetection | undefined;

function run(file: string, args: string[], timeout = 10000) {
  try {
    return spawnPackageManagerProbe(file, args, {
      ...getSpawnSyncBaseOptions(), stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout,
    });
  } catch {
    return null;
  }
}

const available = (command: string) => run(command, ['--version'], 5000)?.status === 0;

function executable(pm: string) {
  if (pm !== 'bun') return pm;
  const { BUN_INSTALL, HOME, USERPROFILE } = process.env;
  const dirs = [BUN_INSTALL, HOME && join(HOME, '.bun'), USERPROFILE && join(USERPROFILE, '.bun')];
  for (const dir of new Set(dirs)) {
    if (!dir) continue;
    const file = join(dir, 'bin', windows ? 'bun.exe' : 'bun');
    if (available(file)) return file;
  }
  return pm;
}

function globalPaths(pm: string, bins: boolean) {
  const command = executable(pm);
  if (!available(command)) return [];
  const read = (...args: string[]) => getCommandOutput(command, args);
  const paths: string[] = [];
  if (pm === 'yarn') {
    const base = read('global', bins ? 'bin' : 'dir');
    if (base) paths.push(bins ? base : join(base, 'node_modules'));
  } else if (pm === 'bun') {
    const base = read('pm', 'bin', '-g');
    if (base && bins) paths.push(base);
    if (base && !bins) paths.push(resolve(base, '../install/global/node_modules'), resolve(base, '../../node_modules'));
  } else {
    const folder = !bins || pm === 'pnpm' ? read(bins ? 'bin' : 'root', '-g') : null;
    if (folder) paths.push(folder);
    const prefix = read('prefix', '-g');
    if (prefix && bins) paths.push(windows ? prefix : join(prefix, 'bin'));
    if (prefix && !bins) paths.push(windows ? join(prefix, 'node_modules') : getNpmGlobalNodeModulesRoot(prefix));
  }
  return [...new Set(paths.map(dir => resolve(dir)))];
}

function owns(pm: string) {
  const current = getComparablePaths(root);
  const candidates = globalPaths(pm, false).map(dir => join(dir, name));
  for (const dir of globalPaths(pm, true)) {
    const file = join(dir, windows ? 'openchamber.cmd' : 'openchamber');
    if (!existsSync(file)) continue;
    try {
      candidates.push(getWebPackagePaths(pathToFileURL(realpathSync.native(file))).root);
    } catch { continue; }
  }
  if (candidates.some(file => sharesAnyPath(current, getComparablePaths(file)))) return true;
  return pm === 'npm' && available(pm) && resolveCustomNpmGlobalPrefix(pm, root) !== null;
}

function list(pm: string) {
  const command = executable(pm);
  if (pm === 'yarn') return run(command, ['global', 'list', '--depth=0']);
  if (pm === 'bun') return run(command, ['pm', 'ls', '-g']);
  const args = pm === 'pnpm' ? [] : getNpmPrefixArgs(command, root);
  return run(command, ['list', '-g', ...args, '--depth=0', name]);
}

function describe(packageManager: string, reason: string) {
  const packageManagerCommand = executable(packageManager);
  const custom = packageManager === 'npm' && available(packageManagerCommand)
    ? resolveCustomNpmGlobalPrefix(packageManagerCommand, root) : null;
  return {
    packageManager, reason, packagePath: root, packageManagerCommand,
    globalNodeModulesRoot: custom ? getNpmGlobalNodeModulesRoot(custom) : globalPaths(packageManager, false)[0] ?? null,
  };
}

export function detectPackageManagerDetails(fromWorker?: PackageManagerDetection): PackageManagerDetection {
  if (process.env.OPENCHAMBER_RUNTIME === 'desktop') {
    return { packageManager: 'electron', reason: 'desktop-runtime', packagePath: null,
      packageManagerCommand: null, globalNodeModulesRoot: null };
  }
  cached ??= fromWorker ?? select({
    root, describe, owns, forced: process.env.OPENCHAMBER_PACKAGE_MANAGER, agent: process.env.npm_config_user_agent,
    exec: process.env.npm_execpath, invoked: process.argv[1], runtime: process.execPath,
    available: (pm: string) => available(executable(pm)),
    visible(pm: string) {
      if (!available(executable(pm))) return false;
      const result = list(pm);
      return result?.status === 0 && result.stdout.includes('openchamber');
    },
  });
  return { ...cached };
}

export const isUnmanagedInstall = () => (cached ?? detectPackageManagerDetails()).reason === 'unmanaged-install';
export const detectPackageManager = () => (cached ?? detectPackageManagerDetails()).packageManager;

export function getUpdateCommand(pm: string = detectPackageManager(), options: ExecuteUpdateOptions = {}) {
  const version = normalize(String(options.targetVersion ?? ''));
  if (options.targetVersion != null && !version) throw new Error(`Invalid target version for update: ${String(options.targetVersion)}`);
  const command = executable(pm);
  let flags = '';
  if (pm === 'pnpm') {
    const release = normalize(getCommandOutput(command, ['--version']) ?? '');
    if (release && compareVersions(release, '10.4.0') >= 0) flags = ' --allow-build=msgpackr-extract --allow-build=node-pty';
  } else if (pm !== 'bun' && pm !== 'yarn') {
    for (const arg of getNpmPrefixArgs(command, root)) flags += ` ${quotePosixShellArg(arg)}`;
  }
  const quoted = !/\s/.test(command) ? command
    : windows ? `"${command.replaceAll('"', '""')}"` : quotePosixShellArg(command);
  return commandLine(pm, quoted, version || 'latest', flags);
}

export function executeUpdate(pm: string = detectPackageManager(), options: ExecuteUpdateOptions = {}) {
  const command = getUpdateCommand(pm, options);
  if (!options.silent) {
    console.log(`Updating ${name} using ${pm}...`);
    console.log(`Running: ${command}`);
  }
  const { status: exitCode } = spawnSync(command, { ...getSpawnSyncBaseOptions(), shell: true, stdio: 'inherit' });
  const failure = (error: string) => ({ success: false, exitCode, error });
  if (exitCode !== 0) return failure(`Package manager exited with code ${exitCode}`);
  const target = normalize(String(options.targetVersion ?? ''));
  if (!target) return { success: true, exitCode, installedVersion: null };
  const installedVersion = list(pm)?.stdout?.match(/@openchamber\/web[@\s]+v?(\d[\w.+-]*)/)?.[1];
  if (!installedVersion) return failure(`Could not determine the globally installed ${name} version after the update; not reporting success`);
  if (compareVersions(installedVersion, target) !== 0) {
    return failure(`Installed ${name} version ${installedVersion} does not match target ${target}. The package manager may have resolved different metadata or filtered the release.`);
  }
  return { success: true, exitCode, installedVersion };
}

export async function fetchRequiredOpenCodeVersion(version: unknown) {
  const target = normalize(String(version ?? ''));
  if (!target) return null;
  try {
    const { url, headers } = resolveNpmRegistryRequest(name, target);
    const response = await fetchWithOutboundProxy(url, {
      signal: AbortSignal.timeout(10000), headers: { Accept: 'application/json', ...headers },
    });
    if (!response.ok) return null;
    const pkg: unknown = await response.json();
    if (!isRecord(pkg) || !isRecord(pkg.engines)) return null;
    return /^>=\s*v?(\d+\.\d+\.\d+)$/.exec(String(pkg.engines.opencode ?? '').trim())?.[1] ?? null;
  } catch {
    return null;
  }
}

function savedInstallId(file: string) {
  try { return readFileSync(file, 'utf8').trim(); } catch { return ''; }
}

export function getOrCreateInstallId(scope = 'web') {
  const config = process.platform === 'win32' && process.env.APPDATA
    ? join(process.env.APPDATA, 'openchamber') : userConfig();
  const target = ['desktop-electron', 'vscode', 'mobile-capacitor'].includes(scope) ? scope : 'web';
  const filename = join(config, `install-id-${target}`);
  const stored = savedInstallId(filename);
  if (stored) return stored;
  const id = randomUUID();
  mkdirSync(config, { recursive: true });
  writeFileSync(filename, `${id}\n`, { mode: 0o600 });
  return id;
}

export function getCurrentVersion() {
  try {
    const manifest: JsonValue = JSON.parse(readFileSync(getWebPackagePaths().packageJson, 'utf8'));
    return (isRecord(manifest) && manifest.version) || 'unknown';
  } catch {
    return 'unknown';
  }
}

export function readUpdateChannel(currentVersion = getCurrentVersion()) {
  const installed = String(currentVersion || '').includes('-canary.') ? 'canary' : 'stable';
  try {
    const override = process.env.OPENCHAMBER_DATA_DIR?.trim();
    const file = join(override ? resolve(override) : userConfig(), 'settings.json');
    const settings = parseJsonFileText(readFileSync(file, 'utf8'));
    if (isRecord(settings)) {
      const saved = settings.serverUpdateChannel;
      if (saved === 'stable' || saved === 'canary') return saved;
    }
  } catch { return installed; }
  return installed;
}

type Version = JsonValue | undefined;
type Plan = { appType: string; deviceClass: string; platform: string; arch: string; channel: string };
type Asset = { name: string; version: string; url: string };
const planUpdate = binding<(options: UpdateCheckOptions, system: string, arch: string, version: string) => Plan>('other.updatePlan');
const answer = binding<(data: unknown, compare: typeof compareVersions, current: Version) => UpdateCheckResult | null>('other.updateAnswer');
const androidAsset = binding<(assets: unknown, compare: typeof compareVersions) => Asset | null>('other.androidAsset');
const updateUrl = process.env.OPENCHAMBER_UPDATE_API_URL || 'https://api.openchamber.dev/v1/update/check';
const releases = 'https://github.com/openchamber/openchamber/releases/tag/';

async function checkApi(plan: Plan, currentVersion: Version, options: UpdateCheckOptions) {
  try {
    const reportUsage = isUsageReportingAllowed(options.reportUsage);
    const response = await fetchWithOutboundProxy(updateUrl, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        ...plan, currentVersion,
        installId: reportUsage ? options.installId || getOrCreateInstallId(plan.appType) : undefined,
        instanceMode: options.instanceMode || 'unknown', reportUsage,
      }),
    });
    return response.ok ? answer(await response.json(), compareVersions, currentVersion) : null;
  } catch {
    return null;
  }
}

async function android() {
  try {
    const response = await fetchWithOutboundProxy('https://api.github.com/repos/openchamber/openchamber/releases/tags/canary', {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'openchamber-update-check' },
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 404) return null;
    if (!response.ok) return undefined;
    const data: unknown = await response.json();
    const asset = androidAsset(isRecord(data) ? data.assets : undefined, compareVersions);
    if (!asset) return null;
    const url = `https://downloads.openchamber.dev/desktop/canary/${asset.name}`;
    const mirrored = await fetchWithOutboundProxy(url, { method: 'HEAD', signal: AbortSignal.timeout(3000) })
      .then(head => head.ok, () => false);
    return { version: asset.version, url: mirrored ? url : asset.url };
  } catch {
    return undefined;
  }
}

async function tags() {
  const failure = (reason: string) => new Error(`Unable to read the latest version from the npm registry (${reason})`);
  try {
    const request = resolveNpmRegistryRequest(name);
    const response = await fetchWithOutboundProxy(request.url, {
      headers: { Accept: 'application/json', ...request.headers }, signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return failure(`HTTP ${response.status}`);
    const data: { 'dist-tags'?: Record<string, JsonValue> } | null = await response.json();
    return data?.['dist-tags'] ?? {};
  } catch (error) {
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    if (cause instanceof Error && 'code' in cause && typeof cause.code === 'string') return failure(cause.code);
    return failure(error instanceof Error ? error.name : 'unknown error');
  }
}

export async function checkForUpdates(options: UpdateCheckOptions = {}): Promise<UpdateCheckResult> {
  const currentVersion = options.currentVersion || getCurrentVersion();
  const detection = cached ?? await detectPackageManagerInWorker(detectPackageManagerDetails);
  const manager = { packageManager: detection.packageManager, updateCommand: 'openchamber update' };
  const plan = planUpdate(options, process.platform, process.arch, String(currentVersion));
  const web = plan.appType === 'web';
  const unavailable = (error = 'Unable to determine versions') => ({ available: false, currentVersion, error });
  const notes = async (target: Version) =>
    await fetchUpdateNotes<Version>(currentVersion, target, compareVersions, { fetch: fetchWithOutboundProxy }) ?? undefined;
  if (currentVersion !== 'unknown') {
    const channel = web ? readUpdateChannel(currentVersion) : null;
    const remote = checkApi(plan, currentVersion, options);
    if (web && (channel === 'canary' || plan.channel === 'canary')) {
      const [, versions] = await Promise.all([remote, tags()]);
      if (versions instanceof Error) return { ...unavailable(versions.message), ...manager };
      const canary = channel === 'canary';
      const version = normalize(String(versions[canary ? 'canary' : 'latest'] ?? ''));
      if (!version) return { available: false, currentVersion, ...manager };
      const available = canary ? compareVersions(version, currentVersion) > 0 : version !== currentVersion;
      return { available, version, currentVersion, body: available ? await notes(version) : undefined,
        releaseUrl: releases + (canary ? 'canary' : `v${version}`), ...manager };
    }
    if (plan.appType === 'mobile-capacitor' && plan.platform === 'android') {
      const [, apk] = await Promise.all([remote, android()]);
      if (apk === undefined) return unavailable();
      const available = apk !== null && compareVersions(apk.version, currentVersion) > 0;
      return { available, version: apk?.version, currentVersion, body: available ? await notes(apk?.version) : undefined,
        releaseUrl: releases + 'canary', downloadUrl: available ? apk?.url : undefined };
    }
    const result = await remote;
    if (result) {
      if (result.available && web) {
        const versions = await tags();
        if (versions instanceof Error) return unavailable(versions.message);
        result.available = !!versions.latest && compareVersions(versions.latest, result.version) >= 0;
      }
      return { ...result, ...manager };
    }
  }
  const versions = await tags();
  if (versions instanceof Error) return unavailable(versions.message);
  const version = versions.latest;
  if (!version || currentVersion === 'unknown') return unavailable();
  const available = compareVersions(version, currentVersion) > 0;
  return { available, version, currentVersion, body: available ? await notes(version) : undefined,
    releaseUrl: `${releases}v${version}`, ...manager };
}
