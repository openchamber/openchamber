import { withSettingsFileLock } from './settings-lock.js';
import { SettingsWriteConflict } from './settings-file-state.js';
import { createExternalSettingsReconciler } from './settings-reconciliation.js';
import type { SettingsFileChange } from './settings-file-state.js';
import type { createSettingsWriteQueue } from './settings-write-queue.js';

const SAVE_ATTEMPTS = 5;

type TakenInListener = (changes: SettingsFileChange[]) => void;

type ReconcilerOptions = Parameters<typeof createExternalSettingsReconciler>[0];

export const createExclusiveSettingsSave = (options: ReconcilerOptions) => {
  const { settingsFileState, settingsFilePath } = options;
  const takeIn = createExternalSettingsReconciler(options);
  const listeners = new Set<TakenInListener>();
  const withLock = <Result>(operation: () => Promise<Result>) => withSettingsFileLock(settingsFilePath, operation);

  const takeInPending = async () => {
    await settingsFileState.readForWrite('settings');
    await settingsFileState.readForWrite('preferences');
    const source = (['settings', 'preferences'] as const).find((key) => settingsFileState.hasUnreportedChanges(key));
    if (!source) return;
    return takeIn({ source, changedKeys: settingsFileState.getPendingChangedKeys(source) });
  };

  const applyTakenIn = async ({ apply, changes }: Awaited<ReturnType<typeof takeIn>>) => {
    await apply();
    if (changes.length > 0) for (const listener of listeners) listener(changes);
  };

  const exclusiveSave = async <Result>(save: (attempt: number) => Promise<Result>) => {
    const reconciled: Awaited<ReturnType<typeof takeIn>>[] = [];
    try {
      return await withLock(async () => {
        for (let attempt = 1; ; attempt += 1) {
          try {
            const pending = await takeInPending();
            if (pending) reconciled.push(pending);
            return await save(attempt);
          } catch (error) {
            if (!(error instanceof SettingsWriteConflict) || attempt === SAVE_ATTEMPTS) throw error;
          }
        }
      });
    } finally {
      for (const result of reconciled) await applyTakenIn(result);
    }
  };

  const subscribeTakenIn = (listener: TakenInListener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };

  const createReconcile = (enqueue: ReturnType<typeof createSettingsWriteQueue>['enqueue']) => (
    (change: SettingsFileChange) => enqueue(async () => {
      let committed: Awaited<ReturnType<typeof takeIn>> | undefined;
      let result;
      try {
        result = await withLock(async () => {
          committed = await takeIn(change);
          return committed;
        });
      } catch (error) {
        if (committed) await applyTakenIn(committed);
        throw error;
      }
      await result.apply();
      return result.changes;
    })
  );

  return { withLock, exclusiveSave, subscribeTakenIn, createReconcile };
};
