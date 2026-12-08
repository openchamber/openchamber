import { existsSync } from 'fs';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);

export type TranscribeCppModule = typeof import('transcribe-cpp');

let cachedModule: Promise<TranscribeCppModule> | null = null;

function libraryFilename(platform = process.platform) {
  if (platform === 'darwin') {
    return 'libtranscribe.dylib';
  }
  if (platform === 'win32') {
    return 'transcribe.dll';
  }
  return 'libtranscribe.so';
}

export function transcribeCppPlatformPackages(platform = process.platform, arch = process.arch) {
  if (platform === 'darwin') {
    if (arch === 'arm64') return ['@transcribe-cpp/darwin-arm64-metal'];
    if (arch === 'x64') return ['@transcribe-cpp/darwin-x64-cpu'];
    return [];
  }
  if (platform === 'linux') {
    if (arch === 'x64') return ['@transcribe-cpp/linux-x64-cuda', '@transcribe-cpp/linux-x64-cpu-vulkan'];
    if (arch === 'arm64') return ['@transcribe-cpp/linux-arm64-cpu-vulkan'];
    return [];
  }
  if (platform === 'win32') {
    if (arch === 'x64') return ['@transcribe-cpp/win32-x64-cuda', '@transcribe-cpp/win32-x64-cpu-vulkan'];
    return [];
  }
  return [];
}

function transcribeCppResolvers() {
  try {
    const resolved = import.meta.resolve('transcribe-cpp');
    const entryPath = resolved.startsWith('file:') ? fileURLToPath(resolved) : resolved;
    return [createRequire(entryPath), require];
  } catch {
    return [require];
  }
}

export function resolveTranscribeCppLibraryPath(
  env: NodeJS.ProcessEnv = process.env,
  platform = process.platform,
  arch = process.arch,
) {
  const override = env.TRANSCRIBE_LIBRARY?.trim();
  if (override) {
    return existsSync(override) ? override : null;
  }

  const libName = libraryFilename(platform);
  const resolvers = transcribeCppResolvers();
  for (const packageName of transcribeCppPlatformPackages(platform, arch)) {
    for (const resolver of resolvers) {
      try {
        const pkgJson = resolver.resolve(`${packageName}/package.json`);
        const dir = path.dirname(pkgJson);
        const unpackedDir = dir.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
        const unpackedLib = path.join(unpackedDir, libName);
        if (existsSync(unpackedLib)) {
          return unpackedLib;
        }
        const packedLib = path.join(dir, libName);
        if (existsSync(packedLib)) {
          return packedLib;
        }
      } catch {
        continue;
      }
    }
  }
  return null;
}

export function isTranscribeCppAvailable(
  env: NodeJS.ProcessEnv = process.env,
  platform = process.platform,
  arch = process.arch,
) {
  return resolveTranscribeCppLibraryPath(env, platform, arch) !== null;
}

export function applyTranscribeCppLoaderEnv(
  env: NodeJS.ProcessEnv,
  platform = process.platform,
  arch = process.arch,
) {
  const existing = env.TRANSCRIBE_LIBRARY?.trim();
  if (existing) {
    return { libraryPath: existsSync(existing) ? existing : null };
  }
  const libraryPath = resolveTranscribeCppLibraryPath(env, platform, arch);
  if (libraryPath) {
    env.TRANSCRIBE_LIBRARY = libraryPath;
  }
  return { libraryPath };
}

export async function loadTranscribeCppModule(): Promise<TranscribeCppModule> {
  if (!cachedModule) {
    applyTranscribeCppLoaderEnv(process.env);
    cachedModule = import('transcribe-cpp').catch((error) => {
      cachedModule = null;
      throw error;
    });
  }
  return cachedModule;
}
