import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

import { backupOpenCodeDatabase, resolveOpenCodeDatabasePath } from './database-backup.js';
import { stopLegacyMaduoduoServices } from './legacy-services.js';
import {
  installMaduoduoSkills,
  resolveBundledSkillsRoot,
  resolveSkillsInstallRoot,
} from './skills-install.js';
import type { LegacyServiceMigrationResult, RunCommand } from './legacy-services.js';
import type { SkillsInstallResult } from './skills-install.js';

export const WINDOWS_SERVICE_MIGRATION_VERSION = 1;

export interface MaduoduoRuntimePaths {
  installDir: string;
  opencodeBinary: string;
  maduoduoBinary: string;
  opencodeDataDir: string;
  opencodeDataPath: string;
  runtimeState: string;
}

export interface ResolveMaduoduoRuntimePathsOptions {
  platform?: NodeJS.Platform;
  home?: string;
  env?: NodeJS.ProcessEnv;
}

export const resolveMaduoduoRuntimePaths = ({
  platform = process.platform,
  home = os.homedir(),
  env = process.env,
}: ResolveMaduoduoRuntimePathsOptions = {}): MaduoduoRuntimePaths => {
  const installDir = platform === 'win32'
    ? path.join(env.LOCALAPPDATA?.trim() || path.join(home, 'AppData', 'Local'), 'Programs', 'opencode')
    : path.join(home, '.local', 'bin');
  const openchamberDir = env.OPENCHAMBER_DATA_DIR?.trim()
    ? path.resolve(env.OPENCHAMBER_DATA_DIR.trim())
    : path.join(home, '.config', 'openchamber');

  const opencodeDataDir = path.join(env.XDG_DATA_HOME?.trim() || path.join(home, '.local', 'share'), 'opencode');

  return {
    installDir,
    opencodeBinary: path.join(installDir, platform === 'win32' ? 'opencode.exe' : 'opencode'),
    maduoduoBinary: path.join(installDir, platform === 'win32' ? 'maduoduo.cmd' : 'maduoduo'),
    opencodeDataDir,
    opencodeDataPath: resolveOpenCodeDatabasePath(env, opencodeDataDir),
    runtimeState: path.join(openchamberDir, 'maduoduo-runtime-state.json'),
  };
};

export interface InstallMaduoduoRuntimeOptions {
  resourcesPath?: string;
  platform?: NodeJS.Platform;
  home?: string;
  env?: NodeJS.ProcessEnv;
  runCommand?: RunCommand;
  getBinaryVersion?: (binaryPath: string) => string | null;
  now?: () => number;
  logger?: Pick<Console, 'warn'>;
}

export interface InstallMaduoduoRuntimeResult {
  paths: MaduoduoRuntimePaths;
  opencodeBinary: string;
  bundledVersion: string;
  previousVersion: string | null;
  alreadyCurrent: boolean;
  databaseBackupDir: string | null;
  legacyServices: LegacyServiceMigrationResult;
  skills: SkillsInstallResult;
}

const runtimeStateSchema = z.record(z.string(), z.json());
type RuntimeState = z.infer<typeof runtimeStateSchema>;

const readRuntimeState = (statePath: string): RuntimeState => {
  if (!fs.existsSync(statePath)) return {};
  try {
    const parsed = runtimeStateSchema.safeParse(JSON.parse(fs.readFileSync(statePath, 'utf8')));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
};

const writeJsonAtomic = (filePath: string, value: RuntimeState) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tempPath, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tempPath, filePath);
};

const statFile = (filePath: string) => {
  try {
    const info = fs.statSync(filePath);
    return info.isFile() ? info : null;
  } catch {
    return null;
  }
};

const readBinaryVersion = (binaryPath: string): string | null => {
  const result = spawnSync(binaryPath, ['--version'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 30_000,
    windowsHide: true,
  });
  if (result.status !== 0) return null;
  const match = `${result.stdout || ''}\n${result.stderr || ''}`.match(/(\d+\.\d+\.\d+)/);
  return match ? `${match[1]}` : null;
};

const copyExecutable = (sourcePath: string, targetPath: string, platform: NodeJS.Platform) => {
  const sourceStat = statFile(sourcePath);
  if (!sourceStat) {
    throw new Error(`Bundled OpenCode CLI file not found: ${sourcePath}`);
  }
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  if (platform === 'win32') {
    fs.copyFileSync(sourcePath, targetPath);
    return;
  }

  const stagedPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.copyFileSync(sourcePath, stagedPath);
    fs.chmodSync(stagedPath, 0o755);
    fs.renameSync(stagedPath, targetPath);
  } finally {
    fs.rmSync(stagedPath, { force: true });
  }
};

const wrapperContent = (platform: NodeJS.Platform) => (
  platform === 'win32'
    ? '@echo off\r\n"%~dp0opencode.exe" %*\r\n'
    : '#!/usr/bin/env bash\nexec "$(dirname "$0")/opencode" "$@"\n'
);

export const installBundledMaduoduoRuntime = ({
  resourcesPath,
  platform = process.platform,
  home = os.homedir(),
  env = process.env,
  runCommand,
  getBinaryVersion = readBinaryVersion,
  now = Date.now,
  logger = console,
}: InstallMaduoduoRuntimeOptions = {}): InstallMaduoduoRuntimeResult => {
  if (!resourcesPath) {
    throw new Error('Missing Electron resources path');
  }

  const paths = resolveMaduoduoRuntimePaths({ platform, home, env });
  const runtimeState = readRuntimeState(paths.runtimeState);
  const windowsServicesMigrated = platform === 'win32'
    && runtimeState.windowsServiceMigrationVersion === WINDOWS_SERVICE_MIGRATION_VERSION;
  const legacyServices: LegacyServiceMigrationResult = windowsServicesMigrated
    ? { platform, migrated: false, entries: [] }
    : stopLegacyMaduoduoServices({ platform, home, runCommand, logger });

  const binaryName = platform === 'win32' ? 'opencode.exe' : 'opencode';
  const sourceBinary = path.join(resourcesPath, 'opencode-cli', binaryName);
  const sourceStat = statFile(sourceBinary);
  if (!sourceStat) {
    throw new Error(`Bundled OpenCode CLI not found: ${sourceBinary}`);
  }
  const bundledVersion = getBinaryVersion(sourceBinary);
  if (!bundledVersion) {
    throw new Error(`Unable to determine bundled OpenCode CLI version: ${sourceBinary}`);
  }

  const targetStat = statFile(paths.opencodeBinary);
  const previousVersion = targetStat ? getBinaryVersion(paths.opencodeBinary) : null;
  const alreadyCurrent = targetStat !== null
    && previousVersion === bundledVersion
    && targetStat.size === sourceStat.size;

  let databaseBackupDir: string | null = null;
  if (!alreadyCurrent) {
    databaseBackupDir = backupOpenCodeDatabase({
      dataDir: paths.opencodeDataDir,
      dbPath: paths.opencodeDataPath,
      version: bundledVersion,
      now,
    }).backupDir;
    copyExecutable(sourceBinary, paths.opencodeBinary, platform);
  }

  fs.mkdirSync(paths.installDir, { recursive: true });
  fs.writeFileSync(paths.maduoduoBinary, wrapperContent(platform), 'utf8');
  if (platform !== 'win32') {
    fs.chmodSync(paths.maduoduoBinary, 0o755);
  }

  const skills = installMaduoduoSkills({
    sourceRoot: resolveBundledSkillsRoot(resourcesPath),
    targetRoot: resolveSkillsInstallRoot(home),
    installedSignature: runtimeState.installedSkillsSignature,
    logger,
  });

  const nextRuntimeState = skills.complete
    ? { ...runtimeState, opencodeRuntimeVersion: bundledVersion, installedSkillsSignature: skills.signature }
    : { ...runtimeState, opencodeRuntimeVersion: bundledVersion };
  const windowsState = platform === 'win32' && !windowsServicesMigrated
    ? { ...nextRuntimeState, windowsServiceMigrationVersion: WINDOWS_SERVICE_MIGRATION_VERSION }
    : nextRuntimeState;
  if (JSON.stringify(windowsState) !== JSON.stringify(runtimeState)) {
    writeJsonAtomic(paths.runtimeState, windowsState);
  }

  return {
    paths,
    opencodeBinary: paths.opencodeBinary,
    bundledVersion,
    previousVersion,
    alreadyCurrent,
    databaseBackupDir,
    legacyServices,
    skills,
  };
};
