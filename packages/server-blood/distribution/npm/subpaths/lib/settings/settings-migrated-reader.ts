import { normalizeSettingsSurface } from './settings-files.js';
import { SettingsWriteConflict } from './settings-file-state.js';
import { createSettingsWriteQueue } from './settings-write-queue.js';
import type { createMigratedSettingsReader as Create } from '../../../contracts/lib/settings/settings-migrated-reader.js';

export const createMigratedSettingsReader: typeof Create = deps => {
  const { exclusive, cleanupTempFiles, readSettings, readMigratedSettings, writeSettings } = deps;
  let cleaned = false;
  let scheduled: Promise<void> | null = null;
  function migrate() {
    if (scheduled || !queue.isIdle()) return scheduled;
    scheduled = queue.enqueue(() => exclusive.withLock(async () => {
      const current = await readMigratedSettings();
      if (current.writable) await writeSettings(current.settings);
    })).catch(error => {
      if (!(error instanceof SettingsWriteConflict)) throw error;
    }).finally(() => { scheduled = null; });
    return scheduled;
  }
  const readSettingsFromDiskMigrated: ReturnType<typeof Create>['readSettingsFromDiskMigrated'] = async ({ surface = null } = {}) => {
    if (!cleaned) {
      cleaned = true;
      await cleanupTempFiles();
    }
    const current = await readMigratedSettings();
    const pending = current.writable ? migrate() : null;
    await pending;
    if (!normalizeSettingsSurface(surface)) return current.settings;
    if (current.writable && !pending) return (await readMigratedSettings({ surface })).settings;
    return readSettings({ surface });
  };
  const queue = createSettingsWriteQueue(readSettingsFromDiskMigrated, writeSettings, exclusive.exclusiveSave);
  return { readSettingsFromDiskMigrated, enqueue: queue.enqueue, updateSettingsFromDisk: queue.updateSettingsFromDisk };
};
