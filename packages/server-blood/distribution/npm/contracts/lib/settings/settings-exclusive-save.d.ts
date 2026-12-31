import { createExternalSettingsReconciler } from './settings-reconciliation.js';
import type { SettingsFileChange } from './settings-file-state.js';
import type { createSettingsWriteQueue } from './settings-write-queue.js';
type TakenInListener = (changes: SettingsFileChange[]) => void;
type ReconcilerOptions = Parameters<typeof createExternalSettingsReconciler>[0];
export declare const createExclusiveSettingsSave: (options: ReconcilerOptions) => {
    withLock: <Result>(operation: () => Promise<Result>) => Promise<Result>;
    exclusiveSave: <Result>(save: (attempt: number) => Promise<Result>) => Promise<Result>;
    subscribeTakenIn: (listener: TakenInListener) => () => void;
    createReconcile: (enqueue: ReturnType<typeof createSettingsWriteQueue>['enqueue']) => (change: SettingsFileChange) => Promise<SettingsFileChange[]>;
};
export {};
