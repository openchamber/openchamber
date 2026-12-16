import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

import { writePrivateFileAtomic } from '../opencode/atomic-write.js';
import { hasErrorCode } from './input-guards.js';
import type { JsonObject } from '../shared/json-values.js';

export const PLUGIN_SECRET_MARKER_KEY = '$openchamberPluginSecret';
export const PLUGIN_SECRET_MARKER_VERSION = 1;
export const PLUGIN_SECRETS_DIR_ENV = 'OPENCHAMBER_PLUGIN_SECRETS_DIR';
export const PLUGIN_SECRET_BINDINGS_FILE = 'guest-plugin-secret-bindings.json';

const KEYCHAIN_SERVICE = 'com.openchamber.plugin-secrets';
const SECRET_ID = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const FIELD_ID = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
const INSTALLATION_ID = /^[A-Za-z0-9_-]{1,128}$/;
const SECRET_VERSION = /^[A-Za-z0-9_-]{1,128}$/;

export class PluginSecretStorageError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PluginSecretStorageError';
  }
}

export type PluginSecretKey = {
  guestId: string;
  installationId: string;
  fieldId: string;
  version: string;
};

export type PluginSecretMarker = {
  [PLUGIN_SECRET_MARKER_KEY]: typeof PLUGIN_SECRET_MARKER_VERSION;
};

export type PluginSecretBinding = {
  directory: string;
  guestId: string;
  installationId: string;
  fields: Record<string, string>;
};

export type PluginSecretVault = {
  readonly available: boolean;
  readonly reason?: string;
  readonly versionPrefix?: string;
  get: (key: PluginSecretKey) => Promise<string | null>;
  set: (key: PluginSecretKey, value: string) => Promise<void>;
  delete: (key: PluginSecretKey) => Promise<void>;
};

export type VaultCommandResult = {
  code: number | null;
  stdout: string;
  stderr: string;
};

export type VaultCommandRunner = (
  command: string,
  args: readonly string[],
  options: { input?: string | undefined; env?: NodeJS.ProcessEnv | undefined },
) => Promise<VaultCommandResult>;

export type CreatePluginSecretVaultOptions = {
  dataDir: string;
  env?: NodeJS.ProcessEnv | undefined;
  platform?: NodeJS.Platform | undefined;
  runCommand?: VaultCommandRunner | undefined;
  securityBinary?: string | undefined;
  keychainPath?: string | undefined;
  powershellBinary?: string | undefined;
  secretToolBinary?: string | undefined;
};

const bindingSchema = z.object({
  directory: z.string().min(1).refine((value) => path.isAbsolute(value) && !value.includes('\0')),
  guestId: z.string().regex(SECRET_ID),
  installationId: z.string().regex(INSTALLATION_ID),
  fields: z.record(z.string().regex(FIELD_ID), z.string().regex(SECRET_VERSION)).refine((fields) => Object.keys(fields).length <= 32),
}).strict();

const bindingsFileSchema = z.object({
  version: z.literal(1),
  plugins: z.array(bindingSchema),
}).strict();

const runCommandProcess: VaultCommandRunner = (command, args, options) => new Promise((resolve, reject) => {
  let settled = false;
  const child = spawn(command, [...args], {
    env: options.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    timeout: 15_000,
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => { stdout += chunk; });
  child.stderr.on('data', (chunk: string) => { stderr += chunk; });
  child.on('error', (error) => {
    if (settled) return;
    settled = true;
    reject(error);
  });
  child.on('close', (code) => {
    if (settled) return;
    settled = true;
    resolve({ code, stdout, stderr });
  });
  child.stdin.on('error', () => {
    if (settled) return;
    settled = true;
    reject(new PluginSecretStorageError('Protected storage closed its input'));
  });
  if (options.input !== undefined) child.stdin.end(options.input, 'utf8');
  else child.stdin.end();
});

const isExecutableFile = (candidate: string): boolean => {
  try {
    const stat = fs.statSync(candidate);
    if (!stat.isFile()) return false;
    if (process.platform === 'win32') return true;
    fs.accessSync(candidate, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

const findOnPath = (binary: string, env: NodeJS.ProcessEnv): string | null => {
  if (path.isAbsolute(binary)) return isExecutableFile(binary) ? binary : null;
  const pathValue = env.PATH ?? '';
  for (const directory of pathValue.split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(directory, binary);
    if (isExecutableFile(candidate)) return candidate;
  }
  return null;
};

const hasSecretServiceSession = (env: NodeJS.ProcessEnv): boolean => {
  if ((env.DBUS_SESSION_BUS_ADDRESS ?? '').trim().length > 0) return true;
  const runtimeDir = (env.XDG_RUNTIME_DIR ?? '').trim();
  return runtimeDir.length > 0 && fs.existsSync(path.join(runtimeDir, 'bus'));
};

export const createPluginSecretMarker = (): PluginSecretMarker => ({
  [PLUGIN_SECRET_MARKER_KEY]: PLUGIN_SECRET_MARKER_VERSION,
});

const isRecordValue = (value: unknown): value is Record<string, unknown> => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

export const isPluginSecretMarker = (value: unknown): value is PluginSecretMarker => (
  isRecordValue(value) && value[PLUGIN_SECRET_MARKER_KEY] === PLUGIN_SECRET_MARKER_VERSION
);

const scopeOf = (dataDir: string): string => (
  createHash('sha256').update(path.resolve(dataDir), 'utf8').digest('hex').slice(0, 24)
);

const accountOf = (dataDir: string, key: PluginSecretKey): string => {
  if (!SECRET_ID.test(key.guestId) || !FIELD_ID.test(key.fieldId) || !INSTALLATION_ID.test(key.installationId) || !SECRET_VERSION.test(key.version)) {
    throw new Error('Invalid plugin secret key');
  }
  const installation = createHash('sha256').update(`${key.installationId}:${key.version}`, 'utf8').digest('hex').slice(0, 40);
  return `${scopeOf(dataDir)}:${key.guestId}:${installation}:${key.fieldId}`;
};

const unavailableVault = (reason: string): PluginSecretVault => {
  const unavailable = () => { throw new PluginSecretStorageError(`Protected plugin secret storage is unavailable: ${reason}`); };
  return {
    available: false,
    reason,
    get: async () => unavailable(),
    set: async () => unavailable(),
    delete: async () => unavailable(),
  };
};

const runStorageCommand = async (
  runCommand: VaultCommandRunner,
  command: string,
  args: readonly string[],
  options: { input?: string | undefined; env?: NodeJS.ProcessEnv | undefined },
): Promise<VaultCommandResult> => {
  try {
    return await runCommand(command, args, options);
  } catch (error) {
    throw new PluginSecretStorageError('Could not run protected plugin secret storage command', { cause: error });
  }
};

const stripSingleTrailingNewline = (value: string): string => value.endsWith('\n') ? value.slice(0, -1) : value;

const KEYCHAIN_ENCODING = 'openchamber:b64:';

const keychainText = (value: string) => /^[ -~]+$/.test(value) && !value.startsWith(KEYCHAIN_ENCODING)
  ? value
  : KEYCHAIN_ENCODING + Buffer.from(value, 'utf8').toString('base64');

const shellQuoteInteractive = (value: string): string => `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '')}"`;

const createMacVault = ({
  dataDir,
  env = process.env,
  runCommand,
  securityBinary = '/usr/bin/security',
  keychainPath,
}: {
  dataDir: string;
  env?: NodeJS.ProcessEnv | undefined;
  runCommand: VaultCommandRunner;
  securityBinary?: string | undefined;
  keychainPath?: string | undefined;
}): PluginSecretVault => {
  const binary = securityBinary;
  if (!isExecutableFile(binary)) return unavailableVault('no-system-keychain');
  const keychainArgs = keychainPath ? [keychainPath] : [];
  const get = async (key: PluginSecretKey): Promise<string | null> => {
    const account = accountOf(dataDir, key);
    const result = await runStorageCommand(runCommand, binary, [
      'find-generic-password',
      '-a', account,
      '-s', KEYCHAIN_SERVICE,
      '-w',
      ...keychainArgs,
    ], { env });
    if (result.code === 44) return null;
    if (result.code !== 0) throw new PluginSecretStorageError(`Could not read protected plugin secret (exit ${result.code ?? 'none'})`);
    const text = stripSingleTrailingNewline(result.stdout);
    return text.startsWith(KEYCHAIN_ENCODING) ? Buffer.from(text.slice(KEYCHAIN_ENCODING.length), 'base64').toString('utf8') : text;
  };
  return {
    available: true,
    get,
    set: async (key, value) => {
      const account = accountOf(dataDir, key);
      const hex = Buffer.from(keychainText(value), 'utf8').toString('hex');
      const keychain = keychainArgs.length > 0 ? ` ${shellQuoteInteractive(keychainArgs[0] ?? '')}` : '';
      const input = `add-generic-password -a ${shellQuoteInteractive(account)} -s ${shellQuoteInteractive(KEYCHAIN_SERVICE)} -U -X ${hex}${keychain}\n`;
      const result = await runStorageCommand(runCommand, binary, ['-i'], { env, input });
      if (result.code !== 0) throw new PluginSecretStorageError(`Could not store protected plugin secret (exit ${result.code ?? 'none'})`);
      const stored = await get(key);
      if (stored !== value) throw new PluginSecretStorageError('Protected plugin secret storage did not keep the new value');
    },
    delete: async (key) => {
      const account = accountOf(dataDir, key);
      const keychain = keychainArgs.length > 0 ? ` ${shellQuoteInteractive(keychainArgs[0] ?? '')}` : '';
      const input = `delete-generic-password -a ${shellQuoteInteractive(account)} -s ${shellQuoteInteractive(KEYCHAIN_SERVICE)}${keychain}\n`;
      const result = await runStorageCommand(runCommand, binary, ['-i'], { env, input });
      if (result.code !== 0 && result.code !== 44) throw new PluginSecretStorageError(`Could not delete protected plugin secret (exit ${result.code ?? 'none'})`);
      if (await get(key) !== null) throw new PluginSecretStorageError('Protected plugin secret storage did not delete the secret');
    },
  };
};

const secretToolLookupMissing = (result: VaultCommandResult): boolean => (
  result.code === 1 && result.stdout.length === 0 && (result.stderr.trim().length === 0 || /no such secret|not found/i.test(result.stderr))
);

const createLinuxVault = ({
  dataDir,
  env = process.env,
  runCommand,
  secretToolBinary = 'secret-tool',
}: {
  dataDir: string;
  env?: NodeJS.ProcessEnv | undefined;
  runCommand: VaultCommandRunner;
  secretToolBinary?: string | undefined;
}): PluginSecretVault => {
  const binary = findOnPath(secretToolBinary, env);
  if (!binary) return unavailableVault('no-libsecret');
  if (!hasSecretServiceSession(env)) return unavailableVault('no-secret-service');
  const attributes = (account: string) => ['service', KEYCHAIN_SERVICE, 'account', account];
  return {
    available: true,
    get: async (key) => {
      const account = accountOf(dataDir, key);
      const result = await runStorageCommand(runCommand, binary, ['lookup', ...attributes(account)], { env });
      if (result.code === 0) return stripSingleTrailingNewline(result.stdout);
      if (secretToolLookupMissing(result)) return null;
      throw new PluginSecretStorageError(`Could not read protected plugin secret (exit ${result.code ?? 'none'})`);
    },
    set: async (key, value) => {
      const account = accountOf(dataDir, key);
      const result = await runStorageCommand(runCommand, binary, [
        'store',
        '--label=OpenChamber plugin secret',
        ...attributes(account),
      ], { env, input: value });
      if (result.code !== 0) throw new PluginSecretStorageError(`Could not store protected plugin secret (exit ${result.code ?? 'none'})`);
    },
    delete: async (key) => {
      const account = accountOf(dataDir, key);
      const result = await runStorageCommand(runCommand, binary, ['clear', ...attributes(account)], { env });
      if (result.code !== 0 && !secretToolLookupMissing(result)) throw new PluginSecretStorageError(`Could not delete protected plugin secret (exit ${result.code ?? 'none'})`);
    },
  };
};

const DPAPI_PROTECT_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  'Add-Type -AssemblyName System.Security',
  '$raw = [Console]::In.ReadToEnd().Trim()',
  '$bytes = [Convert]::FromBase64String($raw)',
  '$out = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)',
  '[Console]::Out.Write([Convert]::ToBase64String($out))',
].join('; ');

const DPAPI_UNPROTECT_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  'Add-Type -AssemblyName System.Security',
  '$raw = [Console]::In.ReadToEnd().Trim()',
  '$bytes = [Convert]::FromBase64String($raw)',
  '$out = [Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)',
  '[Console]::Out.Write([Convert]::ToBase64String($out))',
].join('; ');

const createWindowsVault = ({
  dataDir,
  env = process.env,
  runCommand,
  powershellBinary = 'powershell.exe',
}: {
  dataDir: string;
  env?: NodeJS.ProcessEnv | undefined;
  runCommand: VaultCommandRunner;
  powershellBinary?: string | undefined;
}): PluginSecretVault => {
  const systemRoot = (env.SystemRoot ?? env.SYSTEMROOT ?? '').trim();
  const fallbackPowerShell = systemRoot ? path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : '';
  const binary = findOnPath(powershellBinary, env) ?? (fallbackPowerShell && isExecutableFile(fallbackPowerShell) ? fallbackPowerShell : null);
  if (!binary) return unavailableVault('no-dpapi-powershell');
  const directory = path.join(dataDir, 'plugin-secrets-vault');
  const fileOf = (key: PluginSecretKey): string => {
    const account = accountOf(dataDir, key);
    return path.join(directory, `${createHash('sha256').update(account, 'utf8').digest('hex')}.sealed`);
  };
  const runPowerShell = async (script: string, input: string): Promise<string> => {
    const result = await runStorageCommand(runCommand, binary, [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy', 'Bypass',
      '-Command', script,
    ], { env, input });
    if (result.code !== 0) throw new PluginSecretStorageError(`Windows protected plugin secret command failed (exit ${result.code ?? 'none'})`);
    return result.stdout.trim();
  };
  return {
    available: true,
    get: async (key) => {
      const file = fileOf(key);
      let sealed: string;
      try {
        sealed = (await fsp.readFile(file, 'utf8')).trim();
      } catch (error) {
        if (hasErrorCode(error) && error.code === 'ENOENT') return null;
        throw new PluginSecretStorageError('Could not read protected plugin secret from disk', { cause: error });
      }
      if (!/^[A-Za-z0-9+/=]+$/.test(sealed)) throw new PluginSecretStorageError('Protected plugin secret storage is corrupt');
      const base64 = await runPowerShell(DPAPI_UNPROTECT_SCRIPT, sealed);
      return Buffer.from(base64, 'base64').toString('utf8');
    },
    set: async (key, value) => {
      const sealed = await runPowerShell(DPAPI_PROTECT_SCRIPT, Buffer.from(value, 'utf8').toString('base64'));
      if (!/^[A-Za-z0-9+/=]+$/.test(sealed)) throw new PluginSecretStorageError('Windows protected plugin secret command returned no data');
      try {
        await fsp.mkdir(directory, { recursive: true, mode: 0o700 });
        writePrivateFileAtomic(fileOf(key), sealed);
      } catch (error) {
        throw new PluginSecretStorageError('Could not write protected plugin secret to disk', { cause: error });
      }
    },
    delete: async (key) => {
      const file = fileOf(key);
      try {
        await fsp.rm(file, { force: true });
        await fsp.rmdir(directory).catch(() => {});
      } catch (error) {
        throw new PluginSecretStorageError('Could not delete protected plugin secret from disk', { cause: error });
      }
    },
  };
};

export const acceptsSecretVersion = (vault: PluginSecretVault, version: string) =>
  vault.available && (vault.versionPrefix ? version.startsWith(vault.versionPrefix) : !version.startsWith('sealed_'));

const mountedKeyVersions = new Map<string, string | null>();

export const serverPluginSecretVault = (dataDir: string): PluginSecretVault => {
  const vault = createPluginSecretVault({ dataDir });
  if (process.env.OPENCHAMBER_PLUGIN_KEY_FILE === undefined) return vault;
  const version = vault.versionPrefix ?? null;
  if (!mountedKeyVersions.has(dataDir)) mountedKeyVersions.set(dataDir, version);
  if (!version || mountedKeyVersions.get(dataDir) !== version) {
    mountedKeyVersions.set(dataDir, null);
    return unavailableVault('invalid-credential');
  }
  return vault;
};

export const unreadableMountedFields = async (
  vault: PluginSecretVault, guestId: string, installationId: string, fields: Map<string, string>,
) => {
  const unreadable: string[] = [];
  if (!vault.versionPrefix) return unreadable;
  for (const [fieldId, version] of fields) {
    if (!acceptsSecretVersion(vault, version)) continue;
    const value = await vault.get({ guestId, installationId, fieldId, version }).catch(() => null);
    if (value === null) unreadable.push(fieldId);
  }
  return unreadable;
};

const createMountedVault = (dataDir: string, credential: string): PluginSecretVault => {
  let key: Buffer;
  try {
    if (!path.isAbsolute(credential)) return unavailableVault('invalid-credential');
    const file = fs.realpathSync(credential);
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > 66 || (process.platform !== 'win32' && (stat.mode & 0o077) !== 0)
      || file.startsWith(fs.realpathSync(dataDir) + path.sep)) return unavailableVault('invalid-credential');
    const hex = fs.readFileSync(file, 'utf8').trim();
    if (!/^[0-9a-f]{64}$/i.test(hex)) return unavailableVault('invalid-credential');
    key = Buffer.from(hex, 'hex');
  } catch {
    return unavailableVault('invalid-credential');
  }
  const directory = path.join(dataDir, 'plugin-secrets-vault');
  const versionPrefix = `sealed_${createHash('sha256').update(key).digest('hex').slice(0, 32)}_`;
  const record = (entry: PluginSecretKey) => {
    if (!entry.version.startsWith(versionPrefix)) throw new PluginSecretStorageError('Restore the original plugin storage key.');
    const identity = Buffer.from(JSON.stringify([entry.guestId, entry.installationId, entry.fieldId, entry.version]));
    return { identity, file: path.join(directory, `${createHash('sha256').update(identity).digest('hex')}.sealed`) };
  };
  return {
    available: true,
    versionPrefix,
    get: async (entry) => {
      const { identity, file } = record(entry);
      try {
        const bytes = Buffer.from(await fsp.readFile(file, 'utf8'), 'base64');
        if (bytes.length < 29) throw new Error('Incomplete record');
        const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
        decipher.setAAD(identity);
        decipher.setAuthTag(bytes.subarray(12, 28));
        return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
      } catch (error) {
        if (hasErrorCode(error) && error.code === 'ENOENT') return null;
        throw new PluginSecretStorageError('Could not read encrypted plugin secret.');
      }
    },
    set: async (entry, value) => {
      const { identity, file } = record(entry);
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(identity);
      const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      await fsp.mkdir(directory, { recursive: true, mode: 0o700 });
      writePrivateFileAtomic(file, Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64'));
    },
    delete: async (entry) => { await fsp.rm(record(entry).file, { force: true }); },
  };
};

export const createPluginSecretVault = (options: CreatePluginSecretVaultOptions): PluginSecretVault => {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const runCommand = options.runCommand ?? runCommandProcess;
  if (!path.isAbsolute(options.dataDir)) return unavailableVault('no-data-dir');
  if (env.OPENCHAMBER_PLUGIN_KEY_FILE !== undefined) return createMountedVault(options.dataDir, env.OPENCHAMBER_PLUGIN_KEY_FILE);
  if (platform === 'darwin') {
    return createMacVault({
      dataDir: options.dataDir,
      env,
      runCommand,
      securityBinary: options.securityBinary,
      keychainPath: options.keychainPath,
    });
  }
  if (platform === 'linux') {
    return createLinuxVault({
      dataDir: options.dataDir,
      env,
      runCommand,
      secretToolBinary: options.secretToolBinary,
    });
  }
  if (platform === 'win32') {
    return createWindowsVault({
      dataDir: options.dataDir,
      env,
      runCommand,
      powershellBinary: options.powershellBinary,
    });
  }
  return unavailableVault('unsupported-platform');
};

export const pluginSecretBindingsFilePath = (dataDir: string): string => (
  path.join(dataDir, PLUGIN_SECRET_BINDINGS_FILE)
);

export const writePluginSecretBindings = async (
  dataDir: string,
  bindings: readonly PluginSecretBinding[],
): Promise<void> => {
  const normalized = bindings.map((binding) => ({ ...binding, directory: path.resolve(binding.directory) }));
  const parsed = bindingsFileSchema.safeParse({ version: 1, plugins: normalized });
  if (!parsed.success) throw new Error('Invalid plugin secret bindings');
  fs.mkdirSync(dataDir, { recursive: true });
  writePrivateFileAtomic(pluginSecretBindingsFilePath(dataDir), `${JSON.stringify(parsed.data, null, 2)}\n`);
};

export const readPluginSecretBindings = async (dataDir: string): Promise<PluginSecretBinding[]> => {
  try {
    const raw = await fsp.readFile(pluginSecretBindingsFilePath(dataDir), 'utf8');
    const parsed = bindingsFileSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.plugins : [];
  } catch {
    return [];
  }
};

export type ResolvedPluginOptions = {
  options: JsonObject;
  revision?: string;
};

export const resolvePluginOptionMarkers = async (
  target: string,
  options: JsonObject | undefined,
  vault: PluginSecretVault | null,
  bindings: readonly PluginSecretBinding[],
): Promise<ResolvedPluginOptions> => {
  if (!options) return { options: {} };
  const entries = Object.entries(options);
  const hasMarker = entries.some(([, value]) => isPluginSecretMarker(value));
  if (!hasMarker) return { options };
  const targetDirectory = path.resolve(target);
  const binding = bindings.find((entry) => path.resolve(entry.directory) === targetDirectory);
  const resolved: JsonObject = {};
  let markerCount = 0;
  for (const [key, value] of entries) {
    if (!isPluginSecretMarker(value)) {
      resolved[key] = value;
      continue;
    }
    markerCount += 1;
    if (!binding) continue;
    const version = binding.fields[key];
    if (version === undefined) continue;
    if (!vault || !acceptsSecretVersion(vault, version)) continue;
    let secret: string | null = null;
    try {
      secret = await vault.get({
        guestId: binding.guestId,
        installationId: binding.installationId,
        fieldId: key,
        version,
      });
    } catch {
      secret = null;
    }
    if (secret !== null && secret.length > 0) resolved[key] = secret;
  }
  const revision = markerCount > 0
    ? createHash('sha256')
      .update(JSON.stringify(Object.entries(resolved).sort(([left], [right]) => left.localeCompare(right))), 'utf8')
      .digest('hex')
    : undefined;
  return revision === undefined ? { options: resolved } : { options: resolved, revision };
};

export type PluginSecretResolver = {
  resolve: (target: string, options: JsonObject | undefined) => Promise<ResolvedPluginOptions>;
};

export const createRuntimePluginSecretResolver = (
  env: NodeJS.ProcessEnv = process.env,
  providedVault?: PluginSecretVault | null,
): PluginSecretResolver => {
  const dataDir = (env[PLUGIN_SECRETS_DIR_ENV] ?? '').trim();
  const hasDataDir = dataDir.length > 0 && path.isAbsolute(dataDir);
  return {
    resolve: async (target, options) => {
      if (!options) return { options: {} };
      const hasMarker = Object.values(options).some(isPluginSecretMarker);
      if (!hasMarker) return { options };
      const vault = providedVault !== undefined ? providedVault : (hasDataDir ? createPluginSecretVault({ dataDir, env }) : null);
      const bindings = hasDataDir ? await readPluginSecretBindings(dataDir) : [];
      return resolvePluginOptionMarkers(target, options, vault, bindings);
    },
  };
};
