import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';

export type AccountSyncAdapterFactory = (services: AccountSyncServices) => SyncAdapter | SyncAdapter[];

const factories: AccountSyncAdapterFactory[] = [];

export const createAccountSyncAdapters = (services: AccountSyncServices): SyncAdapter[] =>
  factories.flatMap((factory) => factory(services));
