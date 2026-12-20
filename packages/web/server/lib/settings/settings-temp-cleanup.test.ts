import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { cleanupOrphanedSettingsTempFiles } from './settings-temp-cleanup.js';

const OLD_UUID = '123e4567-e89b-42d3-a456-426614174000';
const OTHER_UUID = '123e4567-e89b-42d3-a456-426614174111';
const THIRD_UUID = '123e4567-e89b-42d3-a456-426614174222';
const FOURTH_UUID = '123e4567-e89b-42d3-a456-426614174333';
const FIFTH_UUID = '123e4567-e89b-42d3-a456-426614174444';
const SIXTH_UUID = '123e4567-e89b-42d3-a456-426614174555';
const DEAD_PID = 2_147_483_647;

const hasErrorCode = (error: unknown): error is { code?: unknown } => error != null && Object(error) === error;

const tempName = (basename: string, pid: number, timestamp: number, uuid: string) => (
  `${basename}.tmp-${pid}-${timestamp}-${uuid}`
);

const writeOld = async (filePath: string, timestamp: number) => {
  await fs.writeFile(filePath, '{}');
  await fs.utimes(filePath, timestamp / 1000, timestamp / 1000);
};

describe('cleanupOrphanedSettingsTempFiles', () => {
  it('removes exact abandoned app temp files for local and target pairs separately', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-settings-temp-cleanup-'));
    const localDir = path.join(root, 'local');
    const sharedDir = path.join(root, 'shared');
    const otherDir = path.join(root, 'other');
    await fs.mkdir(localDir);
    await fs.mkdir(sharedDir);
    await fs.mkdir(otherDir);
    try {
      const settingsTarget = path.join(sharedDir, 'openchamber-settings.json');
      const preferencesTarget = path.join(sharedDir, 'openchamber-preferences.json');
      await fs.writeFile(settingsTarget, '{}');
      await fs.writeFile(preferencesTarget, '{}');
      const localSettings = path.join(localDir, 'settings.json');
      const localPreferences = path.join(localDir, 'preferences.json');
      try {
        await fs.symlink('../shared/openchamber-settings.json', localSettings, 'file');
        await fs.symlink('../shared/openchamber-preferences.json', localPreferences, 'file');
      } catch (error) {
        if (hasErrorCode(error) && error.code === 'EPERM') return;
        throw error;
      }

      const now = Date.now();
      const old = now - 120_000;
      const removed = [
        path.join(sharedDir, tempName('openchamber-settings.json', DEAD_PID, old, OLD_UUID)),
        path.join(sharedDir, tempName('openchamber-preferences.json', DEAD_PID, old, OTHER_UUID)),
        path.join(localDir, tempName('settings.json', DEAD_PID, old, THIRD_UUID)),
        path.join(localDir, tempName('preferences.json', DEAD_PID, old, FOURTH_UUID)),
      ];
      const keptOld = [
        path.join(otherDir, tempName('openchamber-settings.json', DEAD_PID, old, FIFTH_UUID)),
        path.join(sharedDir, tempName('settings.json', DEAD_PID, old, SIXTH_UUID)),
        path.join(localDir, tempName('openchamber-settings.json', DEAD_PID, old, OLD_UUID)),
        path.join(localDir, 'settings.json.tmp-manual-backup'),
        path.join(sharedDir, 'openchamber-settings.json.tmp-manual-backup'),
        path.join(localDir, `settings.json.tmp-${DEAD_PID}-${old}-abc123`),
        path.join(sharedDir, tempName('openchamber-settings.json', process.pid, old, OTHER_UUID)),
      ];
      const deadProcessFresh = path.join(sharedDir, tempName('openchamber-settings.json', DEAD_PID, now, THIRD_UUID));
      const oldNameFreshMtime = path.join(sharedDir, tempName('openchamber-preferences.json', DEAD_PID, old, FOURTH_UUID));
      const kept = [...keptOld, deadProcessFresh, oldNameFreshMtime];
      for (const filePath of [...removed, ...keptOld]) {
        await writeOld(filePath, old);
      }
      await fs.writeFile(deadProcessFresh, '{}');
      await fs.writeFile(oldNameFreshMtime, '{}');
      const sharedSymlinkTemp = path.join(sharedDir, tempName('openchamber-preferences.json', DEAD_PID, old, FIFTH_UUID));
      const localSymlinkTemp = path.join(localDir, tempName('settings.json', DEAD_PID, old, SIXTH_UUID));
      await fs.symlink(preferencesTarget, sharedSymlinkTemp, 'file');
      await fs.symlink(settingsTarget, localSymlinkTemp, 'file');

      await cleanupOrphanedSettingsTempFiles({
        fsPromises: fs,
        path,
        settingsFilePath: localSettings,
        preferencesFilePath: localPreferences,
        now,
      });

      for (const filePath of removed) await expect(fs.access(filePath)).rejects.toMatchObject({ code: 'ENOENT' });
      for (const filePath of kept) expect(await fs.lstat(filePath)).toBeDefined();
      expect((await fs.lstat(sharedSymlinkTemp)).isSymbolicLink()).toBe(true);
      expect((await fs.lstat(localSymlinkTemp)).isSymbolicLink()).toBe(true);
      expect(await fs.readFile(settingsTarget, 'utf8')).toBe('{}');
      expect(await fs.readFile(preferencesTarget, 'utf8')).toBe('{}');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
