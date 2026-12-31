import { createRequire } from 'module';
import path from 'path';
import { existsSync } from 'fs';

const require = createRequire(import.meta.url);

export interface PiperPhonemize {
  initialize(dataDir: string): number;
  phonemize(text: string, voice: string): number[][] | null;
}

interface PiperResolveDeps {
  requireWrapper?: () => PiperPhonemize;
  requireAddon?: (addonPath: string) => PiperPhonemize;
  resolvers?: Array<{ resolve: (id: string) => string }>;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
}

let phonemizer: PiperPhonemize | null = null;

function piperPlatformPackageName(platform = process.platform, arch = process.arch) {
  const normalizedPlatform = platform === 'win32' ? 'win' : platform;
  return `piper-phonemize-${normalizedPlatform}-${arch}`;
}

function piperLoaderEnvKey(platform = process.platform) {
  if (platform === 'linux') {
    return 'LD_LIBRARY_PATH';
  }
  if (platform === 'darwin') {
    return 'DYLD_LIBRARY_PATH';
  }
  if (platform === 'win32') {
    return 'PATH';
  }
  return null;
}

function prependEnvPath(existing: string | undefined, value: string) {
  const parts = String(existing ?? '').split(path.delimiter).filter(Boolean);
  if (parts.includes(value)) {
    return parts.join(path.delimiter);
  }
  return [value, ...parts].join(path.delimiter);
}

function findEnvKey(env: NodeJS.ProcessEnv, key: string) {
  const lower = key.toLowerCase();
  for (const k of Object.keys(env)) {
    if (k.toLowerCase() === lower) {
      return k;
    }
  }
  return key;
}

function piperResolvers() {
  try {
    return [createRequire(require.resolve('piper-phonemize-node/package.json')), require];
  } catch {
    return [require];
  }
}

export function resolvePiperLibDir(
  platform = process.platform,
  arch = process.arch,
  resolvers: Array<{ resolve: (id: string) => string }> = piperResolvers(),
) {
  const packageName = piperPlatformPackageName(platform, arch);
  for (const resolver of resolvers) {
    try {
      const pkgJson = resolver.resolve(`${packageName}/package.json`);
      const dir = path.dirname(pkgJson);
      const unpacked = dir.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
      return existsSync(unpacked) ? unpacked : dir;
    } catch {
      continue;
    }
  }
  return null;
}

export function applyPiperLoaderEnv(
  env: NodeJS.ProcessEnv,
  platform = process.platform,
  arch = process.arch,
  resolvers?: Array<{ resolve: (id: string) => string }>,
) {
  const key = piperLoaderEnvKey(platform);
  const libDir = resolvePiperLibDir(platform, arch, resolvers);
  if (!key || !libDir) {
    return { key: null, libDir: null };
  }
  const actualKey = findEnvKey(env, key);
  env[actualKey] = prependEnvPath(env[actualKey], libDir);
  return { key, libDir };
}

function hasMessage(value: unknown): value is { message?: unknown } {
  return value !== null && value !== undefined;
}

export function loadPiperPhonemizeNode(deps: PiperResolveDeps = {}): PiperPhonemize {
  const platform = deps.platform ?? process.platform;
  const arch = deps.arch ?? process.arch;
  const env = deps.env ?? process.env;
  const attempts: string[] = [];

  try {
    const wrapper: PiperPhonemize = deps.requireWrapper
      ? deps.requireWrapper()
      : require('piper-phonemize-node');
    return wrapper;
  } catch (error) {
    const message = hasMessage(error) ? error.message : undefined;
    attempts.push(`piper-phonemize-node: ${message || String(error)}`);
  }

  const libDir = resolvePiperLibDir(platform, arch, deps.resolvers);
  if (libDir) {
    applyPiperLoaderEnv(env, platform, arch, deps.resolvers);
    const addonPath = path.join(libDir, 'piper-phonemize.node');
    if (existsSync(addonPath)) {
      try {
        const addon: PiperPhonemize = deps.requireAddon
          ? deps.requireAddon(addonPath)
          : require(addonPath);
        return addon;
      } catch (error) {
        const message = hasMessage(error) ? error.message : undefined;
        attempts.push(`${addonPath}: ${message || String(error)}`);
      }
    } else {
      attempts.push(`${addonPath}: file not found`);
    }
  } else {
    attempts.push(`${piperPlatformPackageName(platform, arch)}: platform package not installed`);
  }

  throw new Error(
    [
      `Failed to load piper-phonemize-node for ${platform}-${arch}.`,
      `Node ${process.version} (ABI ${process.versions.modules}).`,
      'Load attempts:',
      ...attempts.map((line) => `- ${line}`),
    ].join('\n'),
  );
}

function loadPhonemizer(): PiperPhonemize {
  if (phonemizer) {
    return phonemizer;
  }
  const loaded = loadPiperPhonemizeNode();
  const dataDir = path
    .dirname(require.resolve('piper-phonemize-node/package.json'))
    .replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  if (loaded.initialize(dataDir) < 0) {
    throw new Error(`Failed to initialize espeak-ng from ${dataDir}`);
  }
  phonemizer = loaded;
  return loaded;
}

export function phonemizeWithEspeak(text: string, voice: string): number[][] {
  const sentences = loadPhonemizer().phonemize(text, voice);
  if (!sentences) {
    throw new Error(`espeak-ng failed to phonemize text with voice ${voice}`);
  }
  return sentences.filter((sentence) => sentence.length > 0);
}
