import { windowsGitBinary, windowsLauncherResolver, windowsOpenCodePaths } from './windows-launcher.js';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readEnterprisePolicy } from '../enterprise-mode.js';
import { clearAppImageArgv0FromProcessEnv } from '../inherited-env.js';
import { mergePathValues } from './path-utils.js';
import { WINDOWS_REGISTRY_PATH_KEYS, expandWindowsEnvReferences, parseWindowsRegistryPath, windowsRegistryPathQuery } from './windows-registry-path.js';
import { bundledOpenCodeServerLaunch, canRunBundledOpenCodeServer, defaultBundledOpenCodeServerDirectories, isBundledOpenCodeServer, isRetiredBundledCliSetting, resolveBundledOpenCodeServer } from './bundled-opencode-server.js';
import type { SpawnSyncOptionsWithStringEncoding } from 'node:child_process';
import type { ManagedOpenCodeLaunchSpec } from './launch-contract.js';

export interface OpenCodeEnvState {
  cachedLoginShellEnvSnapshot?: NodeJS.ProcessEnv | null | undefined;
  resolvedOpencodeBinary?: string | null;
  resolvedOpencodeBinarySource?: 'policy' | 'settings' | 'env' | 'bundled' | 'path' | 'fallback' | 'where' | 'shell' | 'unknown' | null | undefined;
  resolvedNodeBinary?: string | null;
  resolvedBunBinary?: string | null;
  resolvedGitBinary?: string | null;
}

export interface OpenCodeEnvDependencies {
  state: OpenCodeEnvState;
  normalizeDirectoryPath: (value: string) => string;
  readSettingsFromDiskMigrated: () => Promise<{ opencodeBinary?: unknown } | null>;
  spawnSync?: (command: string, args: string[], options: SpawnSyncOptionsWithStringEncoding) => OpenCodeEnvProbeResult;
  providedLoginShellEnvSnapshot?: () => NodeJS.ProcessEnv | null | undefined;
  homedir?: () => string;
  wellKnownOpencodePaths?: string[];
  readPinnedOpencodeBinary?: () => string | null;
  isExecutable?: (filePath: string) => boolean;
}

export interface OpenCodeEnvProbeResult {
  status: number | null;
  stdout: string | null;
}

const isString = (value: unknown): value is string => typeof value === 'string';
const isSettingsObject = (value: unknown): value is { opencodeBinary?: unknown } =>
  value !== null && typeof value === 'object';
const desktopProcess: NodeJS.Process & { resourcesPath?: string } = process;

const SHELL_PROBE_TIMEOUT_MS = 5_000;
const WINDOWS_PROBE_TIMEOUT_MS = 10_000;

const LOGIN_SHELL_ENV_MARKER = '__OPENCHAMBER_ENV__';
const LOGIN_SHELL_ENV_COMMAND = `echo ${LOGIN_SHELL_ENV_MARKER}; env -0`;

const WELL_KNOWN_OPENCODE_PATHS = [
  '/opt/homebrew/bin/opencode',
  '/usr/local/bin/opencode',
  '/home/linuxbrew/.linuxbrew/bin/opencode',
  '/usr/bin/opencode',
  '/bin/opencode',
];

const stripShellStartupOutput = (text: string) => {
  const markerLine = `${LOGIN_SHELL_ENV_MARKER}\n`;
  const markerIndex = text.lastIndexOf(markerLine);
  return markerIndex === -1 ? text : text.slice(markerIndex + markerLine.length);
};

export const createOpenCodeEnvRuntime = (deps: OpenCodeEnvDependencies) => {
  const {
    state,
    normalizeDirectoryPath,
    readSettingsFromDiskMigrated,
  } = deps;
  const runSpawnSync = deps.spawnSync ?? spawnSync;
  const readProvidedLoginShellEnvSnapshot = deps.providedLoginShellEnvSnapshot !== undefined
    ? deps.providedLoginShellEnvSnapshot
    : () => undefined;
  const resolveHomeDir = deps.homedir ?? (() => os.homedir());
  const wellKnownOpencodePaths = deps.wellKnownOpencodePaths !== undefined
    ? deps.wellKnownOpencodePaths
    : WELL_KNOWN_OPENCODE_PATHS;
  const readPinnedOpencodeBinary = deps.readPinnedOpencodeBinary ?? (() => readEnterprisePolicy().opencodeBinary);

  const parseNullSeparatedEnvSnapshot = (raw: string) => {
    if (raw.length === 0) {
      return null;
    }

    const result: NodeJS.ProcessEnv = {};
    const entries = raw.split('\0');
    for (const entry of entries) {
      if (!entry) {
        continue;
      }
      const idx = entry.indexOf('=');
      if (idx <= 0) {
        continue;
      }
      const key = entry.slice(0, idx);
      const value = entry.slice(idx + 1);
      result[key] = value;
    }

    if (Object.keys(result).length === 0) {
      return null;
    }

    return result;
  };

  const probeExecutable = (filePath: string) => {
    try {
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) return false;
      if (process.platform === 'win32') {
        const ext = path.extname(filePath).toLowerCase();
        if (!ext) return true;
        return ['.exe', '.cmd', '.bat', '.com'].includes(ext);
      }
      fs.accessSync(filePath, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };
  const isExecutable = deps.isExecutable ?? probeExecutable;

  const searchPathFor = (binaryName: string, searchPath = process.env.PATH || '') => {
    const trimmed = binaryName.trim();
    if (!trimmed) {
      return null;
    }

    const parts = searchPath.split(path.delimiter).filter(Boolean);
    const candidateNames: string[] = [];

    if (process.platform === 'win32' && !path.extname(trimmed)) {
      const pathExt = process.env.PATHEXT || process.env.PathExt || '.COM;.EXE;.BAT;.CMD';
      for (const ext of pathExt.split(';')) {
        const normalizedExt = ext.trim();
        if (!normalizedExt) continue;
        const candidateName = `${trimmed}${normalizedExt.startsWith('.') ? normalizedExt : `.${normalizedExt}`}`;
        if (!candidateNames.some((existing) => existing.toLowerCase() === candidateName.toLowerCase())) {
          candidateNames.push(candidateName);
        }
      }
    }

    candidateNames.push(trimmed);

    for (const dir of parts) {
      for (const candidateName of candidateNames) {
        const candidate = path.join(dir, candidateName);
        if (isExecutable(candidate)) {
          return candidate;
        }
      }
    }
    return null;
  };

  const prependToPath = (dir: string) => {
    const trimmed = dir.trim();
    if (!trimmed) return;
    const current = process.env.PATH || '';
    const parts = current.split(path.delimiter).filter(Boolean);
    if (parts.includes(trimmed)) return;
    process.env.PATH = [trimmed, ...parts].join(path.delimiter);
  };

  const getWindowsShellEnvSnapshot = () => {
    const registryPaths = WINDOWS_REGISTRY_PATH_KEYS.map((key) => {
      const { command, args } = windowsRegistryPathQuery(key);
      try {
        const result = runSpawnSync(command, args, {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          timeout: WINDOWS_PROBE_TIMEOUT_MS,
        });
        if (result.status !== 0) return '';
        const { type, value } = parseWindowsRegistryPath(result.stdout ?? '');
        return type === 'REG_EXPAND_SZ' ? expandWindowsEnvReferences(value) : value;
      } catch {
        return '';
      }
    });
    const PATH = [...registryPaths, process.env.PATH].filter(Boolean).join(path.delimiter);
    return PATH ? { PATH } : null;
  };

  const getLoginShellEnvSnapshot = () => {
    if (state.cachedLoginShellEnvSnapshot !== undefined) {
      return state.cachedLoginShellEnvSnapshot;
    }

    const provided = readProvidedLoginShellEnvSnapshot();
    if (provided !== undefined) {
      state.cachedLoginShellEnvSnapshot = provided;
      return provided;
    }

    if (process.platform === 'win32') {
      const windowsSnapshot = getWindowsShellEnvSnapshot();
      state.cachedLoginShellEnvSnapshot = windowsSnapshot;
      return windowsSnapshot;
    }

    const shellCandidates = [process.env.SHELL, '/bin/zsh', '/bin/bash', '/bin/sh'].filter((value): value is string => Boolean(value));

    for (const shellPath of shellCandidates) {
      if (!isExecutable(shellPath)) {
        continue;
      }

      try {
        const result = runSpawnSync(shellPath, ['-lic', LOGIN_SHELL_ENV_COMMAND], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          maxBuffer: 10 * 1024 * 1024,
          windowsHide: true,
          timeout: SHELL_PROBE_TIMEOUT_MS,
        });

        if (result.status !== 0) {
          continue;
        }

        const parsed = parseNullSeparatedEnvSnapshot(stripShellStartupOutput(result.stdout || ''));
        if (parsed) {
          state.cachedLoginShellEnvSnapshot = parsed;
          return parsed;
        }
      } catch {
        void 0;
      }
    }

    state.cachedLoginShellEnvSnapshot = null;
    return null;
  };

  const applyLoginShellEnvSnapshot = () => {
    clearAppImageArgv0FromProcessEnv();

    const snapshot = getLoginShellEnvSnapshot();
    if (!snapshot) {
      return;
    }

    const skipKeys = new Set(['PWD', 'OLDPWD', 'SHLVL', '_', 'ARGV0']);
    for (const [key, value] of Object.entries(snapshot)) {
      if (skipKeys.has(key)) {
        continue;
      }
      const existing = process.env[key];
      if (isString(existing) && existing.length > 0) {
        continue;
      }
      process.env[key] = value;
    }

    const currentPath = process.env.PATH || '';
    const shellPath = snapshot.PATH || '';
    if (!shellPath) {
      return;
    }

    process.env.PATH = mergePathValues(shellPath, currentPath, path.delimiter);
  };

  const isWslExecutableValue = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return false;
    return /(^|[\\/])wsl(\.exe)?$/i.test(trimmed);
  };

  const isWindowsOpenCodeDesktopAppPath = (candidate: string) => {
    if (process.platform !== 'win32' || path.extname(candidate).toLowerCase() !== '.exe') {
      return false;
    }
    return fs.existsSync(path.join(path.dirname(path.resolve(candidate)), 'resources', 'app.asar'));
  };

  const bundledOpenCodeServerDirectories = () => defaultBundledOpenCodeServerDirectories(desktopProcess.resourcesPath);

  const isBundledOpenCodePath = (candidate: string | null | undefined) => isBundledOpenCodeServer(candidate, bundledOpenCodeServerDirectories());

  const bundledOpenCodeFallback = () => {
    const bundled = resolveBundledOpenCodeServer(bundledOpenCodeServerDirectories());
    if (!bundled || !canRunBundledOpenCodeServer(resolveNodeCliPath)) return null;
    state.resolvedOpencodeBinarySource = 'bundled';
    return bundled;
  };

  const stripWrappingQuotes = (value: string | undefined | null) => {
    const trimmed = value?.trim() ?? '';
    if (trimmed.length >= 2
      && ((trimmed.startsWith('"') && trimmed.endsWith('"'))
        || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
      return trimmed.slice(1, -1).trim();
    }
    return trimmed;
  };

  const resolveOpencodeCliPath = () => {
    const explicit = [
      process.env.OPENCODE_BINARY,
      process.env.OPENCODE_PATH,
      process.env.OPENCHAMBER_OPENCODE_PATH,
      process.env.OPENCHAMBER_OPENCODE_BIN,
    ]
      .map(stripWrappingQuotes)
      .filter(Boolean);

    for (const candidate of explicit) {
      if (isExecutable(candidate) && !isWindowsOpenCodeDesktopAppPath(candidate)) {
        state.resolvedOpencodeBinarySource = 'env';
        return candidate;
      }
    }

    const bundled = bundledOpenCodeFallback();
    if (bundled) return bundled;

    const resolvedFromPath = searchPathFor('opencode');
    if (resolvedFromPath) {
      state.resolvedOpencodeBinarySource = 'path';
      return resolvedFromPath;
    }

    const home = resolveHomeDir();
    const unixFallbacks = [
      path.join(home, '.opencode', 'bin', 'opencode'),
      path.join(home, '.bun', 'bin', 'opencode'),
      path.join(home, '.local', 'bin', 'opencode'),
      path.join(home, 'bin', 'opencode'),
      ...wellKnownOpencodePaths,
    ];

    const fallbacks = process.platform === 'win32' ? windowsOpenCodePaths(home) : unixFallbacks;
    for (const candidate of fallbacks) {
      if (isExecutable(candidate)) {
        state.resolvedOpencodeBinarySource = 'fallback';
        return candidate;
      }
    }

    const found = probeCli('opencode');
    if (found) {
      state.resolvedOpencodeBinarySource = process.platform === 'win32' ? 'where' : 'shell';
    }
    return found;
  };

  const probeCli = (name: 'node' | 'bun' | 'opencode') => {
    if (process.platform === 'win32') {
      try {
        const result = runSpawnSync('where', [name], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          timeout: WINDOWS_PROBE_TIMEOUT_MS,
        });
        if (result.status === 0) {
          const lines = (result.stdout || '')
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);
          const found = lines.find((line) => isExecutable(line) && (name !== 'opencode' || !isWindowsOpenCodeDesktopAppPath(line)));
          if (found) return found;
        }
      } catch {
        void 0;
      }
      return null;
    }

    const shells = [process.env.SHELL, '/bin/zsh', '/bin/bash', '/bin/sh'].filter((value): value is string => Boolean(value));
    for (const shell of shells) {
      if (!isExecutable(shell)) continue;
      try {
        const result = runSpawnSync(shell, ['-lic', `command -v ${name}`], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          timeout: SHELL_PROBE_TIMEOUT_MS,
        });
        if (result.status === 0) {
          const found = (result.stdout || '').trim().split(/\s+/).pop() || '';
          if (found && isExecutable(found)) {
            return found;
          }
        }
      } catch {
        void 0;
      }
    }

    return null;
  };

  const resolveInterpreter = (name: 'node' | 'bun') => {
    const key = name === 'node' ? 'NODE_BINARY' : 'BUN_BINARY';
    for (const value of [process.env[key], process.env[`OPENCHAMBER_${key}`]]) {
      const candidate = value?.trim();
      if (candidate && isExecutable(candidate)) return candidate;
    }
    const fromPath = searchPathFor(name);
    if (fromPath) return fromPath;

    const home = name === 'bun' ? os.homedir() : '';
    const candidates = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].map(dir => `${dir}/${name}`);
    if (name === 'bun') {
      candidates.unshift(path.join(home, '.bun', 'bin', 'bun'));
      if (process.platform === 'win32') {
        const bin = path.join(process.env.USERPROFILE || home, '.bun', 'bin');
        candidates.push(path.join(bin, 'bun.exe'), path.join(bin, 'bun.cmd'));
      }
    }
    return candidates.find(candidate => isExecutable(candidate)) ?? probeCli(name);
  };

  const resolveNodeCliPath = () => resolveInterpreter('node');
  const ensureInterpreter = (name: 'node' | 'bun') => {
    const key = name === 'node' ? 'resolvedNodeBinary' : 'resolvedBunBinary';
    if (state[key]) return state[key];
    const resolved = resolveInterpreter(name);
    if (resolved) {
      prependToPath(path.dirname(resolved));
      state[key] = resolved;
    }
    return resolved;
  };

  const resolveManagedOpenCodeLaunchSpec = (opencodePath: string | null | undefined, { allowBundled = true } = {}): ManagedOpenCodeLaunchSpec => {
    const fallbackBinary = opencodePath != null && opencodePath.trim().length > 0
      ? opencodePath.trim()
      : 'opencode';

    if (allowBundled && isBundledOpenCodePath(fallbackBinary)) return bundledOpenCodeServerLaunch(fallbackBinary, resolveNodeCliPath);

    if (process.platform !== 'win32') {
      return { binary: fallbackBinary, args: [], wrapperType: null };
    }

    return windowsLaunch(fallbackBinary);
  };

  const readShebang = (opencodePath: string) => {
    if (!opencodePath) {
      return null;
    }
    try {
      const fd = fs.openSync(opencodePath, 'r');
      try {
        const buf = Buffer.alloc(256);
        const bytes = fs.readSync(fd, buf, 0, buf.length, 0);
        const head = buf.subarray(0, bytes).toString('utf8');
        const firstLine = head.split(/\r?\n/, 1)[0] || '';
        if (!firstLine.startsWith('#!')) {
          return null;
        }
        const shebang = firstLine.slice(2).trim();
        if (!shebang) {
          return null;
        }
        return shebang;
      } finally {
        try {
          fs.closeSync(fd);
        } catch {
          void 0;
        }
      }
    } catch {
      return null;
    }
  };

  const opencodeShimInterpreter = (opencodePath: string) => {
    const shebang = readShebang(opencodePath);
    if (!shebang) return null;
    if (/\bnode\b/i.test(shebang)) return 'node';
    if (/\bbun\b/i.test(shebang)) return 'bun';
    return null;
  };

  const windowsLaunch = windowsLauncherResolver(
    isExecutable,
    () => ensureInterpreter('node') || resolveNodeCliPath() || 'node',
    () => ensureInterpreter('bun') || resolveInterpreter('bun') || 'bun',
    opencodeShimInterpreter,
  );

  const ensureOpencodeShimRuntime = (opencodePath: string) => {
    const runtime = opencodeShimInterpreter(opencodePath);
    if (runtime) ensureInterpreter(runtime);
  };

  const isMacOpenCodeAppBundlePath = (candidate: string) => {
    if (process.platform !== 'darwin') {
      return false;
    }
    return /\/OpenCode(?: Dev| Beta)?\.app\/Contents\/MacOS\/(?:OpenCode(?: Dev| Beta)?|opencode-cli)$/i.test(candidate);
  };

  const isKnownOpenCodeDesktopAppPath = (candidate: string) => isMacOpenCodeAppBundlePath(candidate)
    || isWindowsOpenCodeDesktopAppPath(candidate);

  const createConfiguredOpencodeBinaryError = (raw: string, normalized: string | null) => {
    const configured = raw.trim();
    const candidate = normalized !== null && normalized.trim().length > 0 ? normalized.trim() : configured;
    const messageSuffix = 'OpenChamber needs the standalone opencode CLI. Install it and set settings.opencodeBinary to the CLI path, for example ~/.opencode/bin/opencode, or leave the setting empty to use PATH lookup.';
    const error: NodeJS.ErrnoException = (() => {
      if (isKnownOpenCodeDesktopAppPath(candidate) || isKnownOpenCodeDesktopAppPath(configured)) {
        const platformName = process.platform === 'win32' ? 'Windows desktop app install' : 'macOS desktop app bundle';
        return new Error(`Configured OpenCode binary points at the ${platformName}, not the CLI: ${candidate}. ${messageSuffix}`);
      }

      try {
        const configuredStat = fs.statSync(configured);
        if (configuredStat.isDirectory()) {
          return new Error(`Configured OpenCode binary directory does not contain an executable ${process.platform === 'win32' ? 'opencode.exe' : 'opencode'}: ${configured}. ${messageSuffix}`);
        }
      } catch {
        void 0;
      }

      try {
        const stat = fs.statSync(candidate);
        if (stat.isDirectory()) {
          return new Error(`Configured OpenCode binary directory does not contain an executable ${process.platform === 'win32' ? 'opencode.exe' : 'opencode'}: ${candidate}. ${messageSuffix}`);
        }
        if (!stat.isFile()) {
          return new Error(`Configured OpenCode binary is not a file: ${candidate}. ${messageSuffix}`);
        }
        return new Error(`Configured OpenCode binary is not executable: ${candidate}. ${messageSuffix}`);
      } catch {
        return new Error(`Configured OpenCode binary not found: ${candidate}. ${messageSuffix}`);
      }
    })();
    error.code = 'OPENCODE_BINARY_INVALID';
    return error;
  };

  const createConfiguredWslOpencodeError = (raw: string) => new Error(
    `Configured settings.opencodeBinary uses WSL but OpenChamber could not resolve a WSL OpenCode command: ${raw}. Ensure WSL is available and opencode is installed in the configured distro.`
  );

  const normalizeOpencodeBinarySetting = (raw: string) => {
    const trimmed = normalizeDirectoryPath(raw).trim();
    if (!trimmed) {
      return '';
    }

    try {
      const stat = fs.statSync(trimmed);
      if (stat.isDirectory()) {
        const bin = process.platform === 'win32' ? 'opencode.exe' : 'opencode';
        return path.join(trimmed, bin);
      }
    } catch {
      void 0;
    }

    return trimmed;
  };

  const createPinnedOpencodeBinaryError = (candidate: string) => {
    const error: NodeJS.ErrnoException = new Error(
      `The OpenCode CLI pinned by your administrator (opencodeBinary in the OpenChamber policy file) is missing or not executable: ${candidate}. `
      + 'Ask your administrator to install the standalone opencode CLI at that path or update the policy.'
    );
    error.code = 'OPENCODE_BINARY_INVALID';
    return error;
  };

  const applyPinnedOpencodeBinary = (): { pinned: false } | { pinned: true; binary: null; error: Error } | { pinned: true; binary: string; error: null } => {
    const pinned = readPinnedOpencodeBinary();
    if (!pinned) {
      if (state.resolvedOpencodeBinarySource === 'policy') {
        delete process.env.OPENCODE_BINARY;
        state.resolvedOpencodeBinary = null;
        state.resolvedOpencodeBinarySource = null;
      }
      return { pinned: false };
    }

    const normalized = normalizeOpencodeBinarySetting(stripWrappingQuotes(pinned));
    if (!normalized || !isExecutable(normalized) || isKnownOpenCodeDesktopAppPath(normalized)) {
      state.resolvedOpencodeBinary = null;
      state.resolvedOpencodeBinarySource = null;
      return { pinned: true, binary: null, error: createPinnedOpencodeBinaryError(normalized || pinned) };
    }
    process.env.OPENCODE_BINARY = normalized;
    prependToPath(path.dirname(normalized));
    state.resolvedOpencodeBinary = normalized;
    state.resolvedOpencodeBinarySource = 'policy';
    ensureOpencodeShimRuntime(normalized);
    return { pinned: true, binary: normalized, error: null };
  };

  const applyOpencodeBinaryFromSettings = async (options: { strict?: boolean } = {}) => {
    const strict = options?.strict === true;
    const pin = applyPinnedOpencodeBinary();
    if (pin.pinned) {
      if (pin.error === null) return pin.binary;
      if (strict) throw pin.error;
      console.warn(pin.error.message);
      return null;
    }
    try {
      const settings = await readSettingsFromDiskMigrated();
      if (!isSettingsObject(settings)) {
        return null;
      }
      if (!Object.prototype.hasOwnProperty.call(settings, 'opencodeBinary')) {
        return null;
      }

      const normalized = isString(settings.opencodeBinary) ? normalizeOpencodeBinarySetting(settings.opencodeBinary) : null;

      if (normalized === '' || (isString(settings.opencodeBinary) && isRetiredBundledCliSetting(settings.opencodeBinary))) {
        if (state.resolvedOpencodeBinarySource === 'settings') {
          delete process.env.OPENCODE_BINARY;
        }
        state.resolvedOpencodeBinary = null;
        state.resolvedOpencodeBinarySource = null;
        return null;
      }

      const raw = isString(settings.opencodeBinary) ? settings.opencodeBinary.trim() : '';
      const explicitWslPath = process.platform === 'win32'
        ? raw.match(/^wsl:\s*(.+)$/i)
        : null;

      if (explicitWslPath && explicitWslPath[1] && explicitWslPath[1].trim().length > 0) {
        if (strict) {
          throw createConfiguredWslOpencodeError(raw);
        }
        console.warn(`Configured settings.opencodeBinary uses WSL, which is no longer supported by OpenChamber desktop: ${raw}`);
        return null;
      }

      if (process.platform === 'win32' && (isWslExecutableValue(raw) || isWslExecutableValue(normalized || ''))) {
        if (strict) {
          throw createConfiguredWslOpencodeError(raw);
        }
        console.warn(`Configured settings.opencodeBinary points to WSL, which is no longer supported by OpenChamber desktop: ${raw}`);
        return null;
      }

      if (normalized && isExecutable(normalized) && !isKnownOpenCodeDesktopAppPath(normalized)) {
        process.env.OPENCODE_BINARY = normalized;
        prependToPath(path.dirname(normalized));
        state.resolvedOpencodeBinary = normalized;
        state.resolvedOpencodeBinarySource = 'settings';
        ensureOpencodeShimRuntime(normalized);
        return normalized;
      }

      if (raw) {
        if (strict) {
          throw createConfiguredOpencodeBinaryError(raw, normalized);
        }
        console.warn(`Configured settings.opencodeBinary is not executable: ${raw}`);
      }
    } catch (error) {
      if (strict) {
        throw error;
      }
    }

    return null;
  };

  const ensureOpencodeCliEnv = () => {
    const pin = applyPinnedOpencodeBinary();
    if (pin.pinned) return pin.binary;

    if (state.resolvedOpencodeBinary) {
      if (state.resolvedOpencodeBinarySource === 'bundled') {
        return state.resolvedOpencodeBinary;
      }
      ensureOpencodeShimRuntime(state.resolvedOpencodeBinary);
      return state.resolvedOpencodeBinary;
    }

    const existing = isString(process.env.OPENCODE_BINARY) ? process.env.OPENCODE_BINARY.trim() : '';
    if (existing && isExecutable(existing)) {
      state.resolvedOpencodeBinary = existing;
      state.resolvedOpencodeBinarySource = state.resolvedOpencodeBinarySource || 'env';
      prependToPath(path.dirname(existing));
      ensureOpencodeShimRuntime(existing);
      return state.resolvedOpencodeBinary;
    }

    const resolved = resolveOpencodeCliPath();
    if (resolved) {
      if (state.resolvedOpencodeBinarySource !== 'bundled') {
        process.env.OPENCODE_BINARY = resolved;
        prependToPath(path.dirname(resolved));
        ensureOpencodeShimRuntime(resolved);
      }
      state.resolvedOpencodeBinary = resolved;
      state.resolvedOpencodeBinarySource = state.resolvedOpencodeBinarySource || 'unknown';
      console.log(`Resolved opencode CLI: ${resolved}`);
      return resolved;
    }
    return null;
  };

  const resolveExplicitGitBinary = () => {
    const explicit = [process.env.GIT_BINARY, process.env.OPENCHAMBER_GIT_BINARY]
      .map((value) => (isString(value) ? value.trim() : ''))
      .filter(Boolean);
    return explicit.map((candidate) => (/[\\/]/.test(candidate) && !path.win32.isAbsolute(candidate) ? path.resolve(candidate) : candidate)).find((candidate) => isExecutable(candidate)) || null;
  };

  const resolveGitBinaryForSpawn = () => {
    if (process.platform !== 'win32') {
      return resolveExplicitGitBinary() || 'git';
    }

    if (state.resolvedGitBinary) {
      return state.resolvedGitBinary;
    }

    state.resolvedGitBinary = resolveExplicitGitBinary() || windowsGitBinary(searchPathFor, isExecutable);
    return state.resolvedGitBinary;
  };

  const clearResolvedOpenCodeBinary = () => {
    state.resolvedOpencodeBinary = null;
  };

  return {
    applyLoginShellEnvSnapshot,
    ensureOpencodeCliEnv,
    applyOpencodeBinaryFromSettings,
    getLoginShellEnvSnapshot,
    resolveOpencodeCliPath,
    isBundledOpenCodePath,
    resolveManagedOpenCodeLaunchSpec,
    isExecutable,
    searchPathFor,
    resolveGitBinaryForSpawn,
    clearResolvedOpenCodeBinary,
  };
};
