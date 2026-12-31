import type { AccountSyncAdapter } from './index.js';
import type { AccountSyncServices } from './services.js';
type Services = Pick<AccountSyncServices, 'projectConfigRuntime' | 'projectIdentityRuntime' | 'scheduledTasksRuntime' | 'homeDir' | 'deviceId'>;
export declare const createTasksSyncAdapter: ({ projectConfigRuntime: store, projectIdentityRuntime: identity, scheduledTasksRuntime: scheduler, homeDir, deviceId }: Services, previousDeviceIds?: string[]) => AccountSyncAdapter;
export {};
