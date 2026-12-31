import { SettingsWriteConflict } from '../../settings-conflict.js';
import { withSettingsFileLock } from './settings-lock.js';
import { createExternalSettingsReconciler } from './settings-reconciliation.js';
import type { createExclusiveSettingsSave as Create } from '../../../contracts/lib/settings/settings-exclusive-save.js';

type API = ReturnType<typeof Create>;
type Taken = Awaited<ReturnType<ReturnType<typeof createExternalSettingsReconciler>>>;

export const createExclusiveSettingsSave: typeof Create = options => {
  const { settingsFileState: state, settingsFilePath } = options;
  const reconcile = createExternalSettingsReconciler(options);
  const listeners = new Set<Parameters<API['subscribeTakenIn']>[0]>();
  const withLock: API['withLock'] = operation => withSettingsFileLock(settingsFilePath, operation);

  async function takePending() {
    await state.readForWrite('settings');
    await state.readForWrite('preferences');
    const source = (['settings', 'preferences'] as const).find(name => state.hasUnreportedChanges(name));
    return source && reconcile({ source, changedKeys: state.getPendingChangedKeys(source) });
  }
  async function announce({ apply, changes }: Taken) {
    await apply();
    if (changes.length) for (const listener of listeners) listener(changes);
  }

  return {
    withLock,
    async exclusiveSave(save) {
      const taken: Taken[] = [];
      try {
        return await withLock(async () => {
          for (let attempt = 1; ; attempt++) {
            try {
              const pending = await takePending();
              if (pending) taken.push(pending);
              return await save(attempt);
            } catch (error) {
              if (attempt === 5 || !(error instanceof SettingsWriteConflict)) throw error;
            }
          }
        });
      } finally {
        for (const change of taken) await announce(change);
      }
    },
    subscribeTakenIn(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    createReconcile: enqueue => change => enqueue(async () => {
      let taken: Taken | undefined;
      try {
        await withLock(async () => { taken = await reconcile(change); });
      } catch (error) {
        if (taken) await announce(taken);
        throw error;
      }
      await taken?.apply();
      return taken?.changes ?? [];
    }),
  };
};
