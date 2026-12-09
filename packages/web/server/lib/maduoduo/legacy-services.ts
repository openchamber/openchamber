import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const LEGACY_LAUNCHD_LABELS = ['com.maduoduo.opencode-server', 'com.maduoduo.dd-controller'] as const;
export const LEGACY_WINDOWS_TASKS = ['MaduoduoOpenCodeServer', 'MaduoduoDDController'] as const;

export interface CommandResult {
  status: number | null;
  stdout?: string | null;
  stderr?: string | null;
}

export type RunCommand = (
  command: string,
  args: string[],
  options: { encoding: 'utf8'; stdio: 'pipe'; windowsHide: true },
) => CommandResult;

export interface LegacyServiceMigrationEntry {
  id: string;
  migrated: boolean;
  reason?: string;
  migratedPath?: string;
}

export interface LegacyServiceMigrationResult {
  migrated: boolean;
  platform: string;
  entries: LegacyServiceMigrationEntry[];
}

interface LegacyServiceMigrationOptions {
  platform?: NodeJS.Platform | undefined;
  home?: string | undefined;
  uid?: number | undefined;
  runCommand?: RunCommand | undefined;
  logger?: Pick<Console, 'warn'> | undefined;
}

const RUN_OPTIONS = { encoding: 'utf8', stdio: 'pipe', windowsHide: true } as const;

const defaultRunCommand: RunCommand = (command, args, options) => {
  const result = spawnSync(command, args, options);
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};

const resolveUid = () => process.getuid?.() ?? 0;

const stopLaunchAgents = (
  home: string,
  uid: number,
  runCommand: RunCommand,
): LegacyServiceMigrationEntry[] => {
  const domain = `gui/${uid}`;
  const entries: LegacyServiceMigrationEntry[] = [];
  for (const label of LEGACY_LAUNCHD_LABELS) {
    const plistPath = path.join(home, 'Library', 'LaunchAgents', `${label}.plist`);
    if (!fs.existsSync(plistPath)) {
      entries.push({ id: label, migrated: false, reason: 'not-installed' });
      continue;
    }

    runCommand('/bin/launchctl', ['bootout', domain, plistPath], RUN_OPTIONS);
    const loaded = runCommand('/bin/launchctl', ['print', `${domain}/${label}`], RUN_OPTIONS);
    if (loaded.status === 0) {
      throw new Error(`Legacy Maduoduo LaunchAgent is still loaded: ${label}`);
    }

    const migratedPath = `${plistPath}.migrated-to-2.0`;
    fs.renameSync(plistPath, migratedPath);
    entries.push({ id: label, migrated: true, migratedPath });
  }
  return entries;
};

const stopWindowsTasks = (
  runCommand: RunCommand,
  logger: Pick<Console, 'warn'>,
): LegacyServiceMigrationEntry[] => {
  const entries: LegacyServiceMigrationEntry[] = [];
  for (const task of LEGACY_WINDOWS_TASKS) {
    const query = runCommand('schtasks.exe', ['/Query', '/TN', task], RUN_OPTIONS);
    if (query.status !== 0) {
      entries.push({ id: task, migrated: false, reason: 'not-installed' });
      continue;
    }

    const end = runCommand('schtasks.exe', ['/End', '/TN', task], RUN_OPTIONS);
    if (end.status !== 0) {
      logger.warn(`[maduoduo] Legacy Windows task was not running: ${task}`);
    }

    const remove = runCommand('schtasks.exe', ['/Delete', '/TN', task, '/F'], RUN_OPTIONS);
    if (remove.status !== 0) {
      throw new Error(`Unable to remove legacy Windows runtime task: ${task}`);
    }
    entries.push({ id: task, migrated: true });
  }
  return entries;
};

export const stopLegacyMaduoduoServices = ({
  platform = process.platform,
  home = os.homedir(),
  uid = resolveUid(),
  runCommand = defaultRunCommand,
  logger = console,
}: LegacyServiceMigrationOptions = {}): LegacyServiceMigrationResult => {
  if (platform === 'win32') {
    const entries = stopWindowsTasks(runCommand, logger);
    return { platform, migrated: entries.some((entry) => entry.migrated), entries };
  }

  if (platform === 'darwin') {
    const entries = stopLaunchAgents(home, uid, runCommand);
    return { platform, migrated: entries.some((entry) => entry.migrated), entries };
  }

  return { platform, migrated: false, entries: [] };
};
