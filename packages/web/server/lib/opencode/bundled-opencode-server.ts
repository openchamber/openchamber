import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROCESS_TITLES, titleArg, titledExecutable } from '../process-title.js';

const ENTRY = 'serve.mjs';
const MANIFEST = path.join('assets', 'manifest.json');
const MIN_BUNDLED_NODE_MAJOR = 22;
const MIN_BUNDLED_NODE_MINOR_FOR_22 = 16;
const MIN_BUNDLED_NODE_MAJOR_AFTER_22 = 24;
const FLOAT16_FLAG = '--js-float16array';

type BundledNodeProbe = {
  version: string | null;
  float16Array: boolean;
  float16ArrayWithFlag: boolean;
};

type BundledNodeProbeFn = (nodeBinary: string) => BundledNodeProbe;

const bundledNodeProbes = new Map<string, BundledNodeProbe>();

export type BundledOpenCodeServerLaunch = {
  binary: string;
  args: string[];
  env: Record<string, string>;
  wrapperType: 'bundled-server';
  nodeVersion: string | null;
};

const entries = (directories: ReadonlyArray<string | null | undefined>): string[] => directories
  .map((directory) => directory?.trim())
  .filter((directory): directory is string => Boolean(directory))
  .map((directory) => path.join(directory, ENTRY));

const canonicalPath = (candidate: string): string => {
  try {
    return fs.realpathSync.native(candidate.trim());
  } catch {
    return path.resolve(candidate.trim());
  }
};

const isFile = (candidate: string): boolean => {
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
};

const LDD_PROBE_BYTES = 8192;
const LDD_PATH = '/usr/bin/ldd';
const ALPINE_RELEASE_PATH = '/etc/alpine-release';

const PT_INTERP = 3;
const MAX_PROGRAM_HEADERS = 256;
const MAX_INTERPRETER_BYTES = 4096;

export type LibcProbe = {
  read: (file: string, offset: number, length: number) => Buffer | null;
  realpath: (file: string) => string | null;
  exists: (file: string) => boolean;
};

type Libc = 'musl' | 'glibc' | null;

const readAt = (file: string, offset: number, length: number): Buffer | null => {
  let fd: number;
  try {
    fd = fs.openSync(file, 'r');
  } catch {
    return null;
  }
  try {
    const buffer = Buffer.alloc(length);
    const read = fs.readSync(fd, buffer, 0, length, offset);
    return buffer.subarray(0, read);
  } catch {
    return null;
  } finally {
    fs.closeSync(fd);
  }
};

const elfInterpreter = (file: string, probe: LibcProbe): string | null => {
  const header = probe.read(file, 0, 64);
  if (!header || header.length < 52 || header.toString('latin1', 0, 4) !== '\x7fELF') return null;
  const is64 = header[4] === 2;
  const le = header[5] === 1;
  const u16 = (buf: Buffer, at: number) => (le ? buf.readUInt16LE(at) : buf.readUInt16BE(at));
  const u32 = (buf: Buffer, at: number) => (le ? buf.readUInt32LE(at) : buf.readUInt32BE(at));
  const word = (buf: Buffer, at: number) => (is64
    ? Number(le ? buf.readBigUInt64LE(at) : buf.readBigUInt64BE(at))
    : u32(buf, at));
  if (is64 && header.length < 64) return null;
  const phoff = word(header, is64 ? 0x20 : 0x1C);
  const phentsize = u16(header, is64 ? 0x36 : 0x2A);
  const phnum = u16(header, is64 ? 0x38 : 0x2C);
  if (phentsize < (is64 ? 56 : 32) || phnum === 0 || phnum > MAX_PROGRAM_HEADERS) return null;
  const table = probe.read(file, phoff, phentsize * phnum);
  if (!table || table.length < phentsize * phnum) return null;
  for (let at = 0; at < table.length; at += phentsize) {
    if (u32(table, at) !== PT_INTERP) continue;
    const offset = word(table, at + (is64 ? 0x08 : 0x04));
    const size = Math.min(word(table, at + (is64 ? 0x20 : 0x10)), MAX_INTERPRETER_BYTES);
    const interp = probe.read(file, offset, size);
    return interp ? interp.toString('latin1').replace(/\0[\s\S]*$/, '') : null;
  }
  return null;
};

const realpathOrNull = (file: string): string | null => {
  try {
    return fs.realpathSync(file);
  } catch {
    return null;
  }
};

const defaultLibcProbe: LibcProbe = { read: readAt, realpath: realpathOrNull, exists: fs.existsSync };

const libcFromInterpreter = (interpreter: string | null): Libc => {
  if (!interpreter) return null;
  if (interpreter.includes('ld-musl-')) return 'musl';
  if (interpreter.includes('ld-linux')) return 'glibc';
  return null;
};

const libcFromLdd = (probe: LibcProbe): Libc => {
  if (probe.realpath(LDD_PATH)?.includes('ld-musl-')) return 'musl';
  const text = probe.read(LDD_PATH, 0, LDD_PROBE_BYTES)?.toString('latin1');
  if (!text) return null;
  if (text.includes('GNU C Library') || text.includes('GNU libc')) return 'glibc';
  if (text.includes('musl')) return 'musl';
  return null;
};

const detectLibc = (execPath: string, probe: LibcProbe): Libc => (
  libcFromInterpreter(elfInterpreter(execPath, probe))
  ?? libcFromLdd(probe)
  ?? (probe.exists(ALPINE_RELEASE_PATH) ? 'musl' : null)
);

export const createLinuxMuslCheck = ({
  platform = process.platform,
  execPath = process.execPath,
  probe = defaultLibcProbe,
}: { platform?: NodeJS.Platform; execPath?: string; probe?: LibcProbe } = {}): (() => boolean) => {
  let cached: boolean | undefined;
  return () => {
    if (cached !== undefined) return cached;
    if (platform !== 'linux') {
      cached = false;
      return cached;
    }
    let libc: Libc;
    try {
      libc = detectLibc(execPath, probe);
    } catch {
      return false;
    }
    if (libc === null) return false;
    cached = libc === 'musl';
    return cached;
  };
};

const isLinuxMusl = createLinuxMuslCheck();

export const isSupportedBundledNodeVersion = (version: string | undefined | null): boolean => {
  if (!version) return false;
  const match = version.trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)/);
  if (!match || match[1] === undefined || match[2] === undefined) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return major >= MIN_BUNDLED_NODE_MAJOR_AFTER_22 || (major === MIN_BUNDLED_NODE_MAJOR && minor >= MIN_BUNDLED_NODE_MINOR_FOR_22);
};

const fileIdentity = (file: string): string => {
  try {
    const stat = fs.statSync(file);
    return `${file}:${stat.size}:${stat.mtimeMs}`;
  } catch {
    return file;
  }
};

const NODE_PROBE_SCRIPT = 'process.stdout.write((process.versions.bun ? "bun" : (process.versions.node || "")) + "|" + typeof Float16Array)';

const runNodeProbe = (nodeBinary: string, withFlag: boolean): string => {
  const result = spawnSync(nodeBinary, [
    ...(withFlag ? [FLOAT16_FLAG] : []),
    '-e',
    NODE_PROBE_SCRIPT,
  ], {
    encoding: 'utf8',
    timeout: 5_000,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return result.status === 0 ? result.stdout.trim() : '';
};

export const parseNodeProbe = (output: string) => {
  const separator = output.lastIndexOf('|');
  const version = separator >= 0 ? output.slice(0, separator) : output;
  return {
    version: version && version !== 'bun' ? version : null,
    float16Array: separator >= 0 && output.slice(separator + 1) === 'function',
  };
};

const probeBundledNode = (nodeBinary: string): BundledNodeProbe => {
  const key = fileIdentity(canonicalPath(nodeBinary));
  const cached = bundledNodeProbes.get(key);
  if (cached !== undefined) return cached;
  const plain = parseNodeProbe(runNodeProbe(nodeBinary, false));
  const probe: BundledNodeProbe = {
    version: plain.version,
    float16Array: plain.float16Array,
    float16ArrayWithFlag: plain.float16Array || parseNodeProbe(runNodeProbe(nodeBinary, true)).float16Array,
  };
  bundledNodeProbes.set(key, probe);
  if (isSupportedBundledNodeVersion(probe.version) && !probe.float16ArrayWithFlag) {
    console.warn(`${nodeBinary} provides no Float16Array, even with ${FLOAT16_FLAG}. Chat works on the bundled OpenCode server, but Code Mode scripts will fail. Use Node 24 or newer to run them.`);
  }
  return probe;
};

export const bundledOpenCodeNodeVersion = (
  resolveNodeBinary: () => string | null | undefined,
  probe: BundledNodeProbeFn = probeBundledNode,
): string | null => {
  if (!process.versions.bun) return process.versions.node ?? null;
  const nodeBinary = resolveNodeBinary()?.trim();
  if (!nodeBinary) return null;
  return probe(nodeBinary).version;
};

export const canRunBundledOpenCodeServer = (
  resolveNodeBinary: () => string | null | undefined,
): boolean => {
  if (!process.versions.bun) {
    return Boolean(process.versions.electron) || isSupportedBundledNodeVersion(process.versions.node);
  }
  return isSupportedBundledNodeVersion(bundledOpenCodeNodeVersion(resolveNodeBinary));
};

export const resolvePackageBundledOpenCodeServerDir = (
  moduleUrl: string = import.meta.url,
  isMusl: () => boolean = isLinuxMusl,
): string | null => {
  if (isMusl()) return null;
  const moduleDir = path.dirname(fileURLToPath(moduleUrl));
  const buildRoot = path.resolve(moduleDir, '..', '..', '..');
  if (path.basename(buildRoot) !== 'build') return null;
  const candidate = path.join(buildRoot, 'opencode-server');
  return isFile(path.join(candidate, ENTRY)) && isFile(path.join(candidate, MANIFEST)) ? candidate : null;
};

export const defaultBundledOpenCodeServerDirectories = (
  resourcesPath?: string | null,
): Array<string | null | undefined> => [
  process.env.OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR,
  resourcesPath ? path.join(resourcesPath, 'opencode-server') : null,
  resolvePackageBundledOpenCodeServerDir(),
];

export const resolveBundledOpenCodeServer = (directories: ReadonlyArray<string | null | undefined>): string | null => (
  entries(directories).find(isFile) ?? null
);

export const isBundledOpenCodeServer = (
  candidate: string | null | undefined,
  directories: ReadonlyArray<string | null | undefined>,
): boolean => {
  if (!candidate?.trim()) return false;
  const canonical = canonicalPath(candidate);
  return entries(directories).some((entry) => canonicalPath(entry) === canonical);
};

const bundledServerEnv = () => {
  const env: BundledOpenCodeServerLaunch['env'] = { UV_THREADPOOL_SIZE: process.env.UV_THREADPOOL_SIZE || '32' };
  if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1';
  return env;
};

export const bundledOpenCodeServerLaunch = (
  entry: string,
  resolveNodeBinary: () => string | null | undefined,
  probe: BundledNodeProbeFn = probeBundledNode,
): BundledOpenCodeServerLaunch => {
  const binary = process.versions.bun ? (resolveNodeBinary() || 'node') : titledExecutable(PROCESS_TITLES.openCode);
  const needsFloat16Flag = !process.versions.electron && (() => {
    const probed = probe(process.versions.bun ? binary : process.execPath);
    return !probed.float16Array && probed.float16ArrayWithFlag;
  })();
  return {
    binary,
    args: [...(needsFloat16Flag ? [FLOAT16_FLAG] : []), titleArg(PROCESS_TITLES.openCode), entry],
    env: bundledServerEnv(),
    wrapperType: 'bundled-server',
    nodeVersion: bundledOpenCodeNodeVersion(resolveNodeBinary, probe),
  };
};

export const isRetiredBundledCliSetting = (configured: string): boolean => {
  const candidate = configured.trim().replace(/^(["'])(.*)\1$/, '$2').trim().replace(/[\\/]+$/, '');
  const retired = /openchamber[^\\/]*(?:\.app[\\/]Contents)?[\\/]resources[\\/]opencode-cli(?:[\\/]opencode(?:\.exe)?)?$/i;
  if (!retired.test(candidate) || fs.existsSync(candidate)) return false;
  console.warn(`settings.opencodeBinary points at the CLI older desktop builds shipped, which no longer exists; using the default OpenCode instead: ${candidate}`);
  return true;
};
