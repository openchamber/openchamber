import path from 'path';
import { stat } from 'fs/promises';

export const CRISPASR_VERSION = '0.8.55';

export type CrispRuntimeArchive = 'zip' | 'tar.gz';

export interface CrispRuntimeAsset {
  url: string;
  bytes: number;
  sha256: string;
  archive: CrispRuntimeArchive;
}

const RUNTIME_ASSETS = {
  'win32-x64': {
    url: 'https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.55/crispasr-windows-x86_64-cpu.zip',
    bytes: 9702256,
    sha256: 'f3b9643b7874e66cd366cda81d37d101677f18ab6e3a3255ff65dae19a439740',
    archive: 'zip',
  },
  'linux-x64': {
    url: 'https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.55/crispasr-linux-x86_64.tar.gz',
    bytes: 45184598,
    sha256: '93fae68ebd8d22e705447ce01d4953003628ec6b42fddf446ea6892a9c6899ed',
    archive: 'tar.gz',
  },
  'linux-arm64': {
    url: 'https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.55/crispasr-linux-arm64.tar.gz',
    bytes: 37932162,
    sha256: '9d70561bb67d6ff2e6922ea4ebc871b1951e3ede353c44b78a34cd1e1f801697',
    archive: 'tar.gz',
  },
  'darwin-x64': {
    url: 'https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.55/crispasr-macos-x86_64.tar.gz',
    bytes: 19681218,
    sha256: 'a2378f2631cdb06f397dc9692d0556c217470950b839f24d9d519af8830e14a1',
    archive: 'tar.gz',
  },
  'darwin-arm64': {
    url: 'https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.55/crispasr-macos-arm64.tar.gz',
    bytes: 19075590,
    sha256: '859b22e9af4114633ddd8d6d02d6ed4c88288fa9fe908306d9c9c93deac00ef2',
    archive: 'tar.gz',
  },
} satisfies Record<string, CrispRuntimeAsset>;

export function crispRuntimeKey(platform: NodeJS.Platform = process.platform, arch: string = process.arch) {
  return `${platform}-${arch}`;
}

export function getCrispRuntimeAsset(platform: NodeJS.Platform = process.platform, arch: string = process.arch) {
  const key = crispRuntimeKey(platform, arch);
  // SAFETY: the key was checked with the `in` operator against this closed catalog.
  return key in RUNTIME_ASSETS ? RUNTIME_ASSETS[key as keyof typeof RUNTIME_ASSETS] : null;
}

export function getCrispRuntimeDir(
  modelsDir: string,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
) {
  return path.join(modelsDir, '.runtime', 'crispasr', CRISPASR_VERSION, crispRuntimeKey(platform, arch));
}

export function getCrispRuntimeExecutable(
  modelsDir: string,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
) {
  return path.join(getCrispRuntimeDir(modelsDir, platform, arch), platform === 'win32' ? 'crispasr.exe' : 'crispasr');
}

export async function isCrispRuntimeInstalled(
  modelsDir: string,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
) {
  try {
    const file = await stat(getCrispRuntimeExecutable(modelsDir, platform, arch));
    return file.isFile() && file.size > 0;
  } catch {
    return false;
  }
}
