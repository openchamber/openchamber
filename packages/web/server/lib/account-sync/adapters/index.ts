import type { SyncAdapter } from '../contracts.js';
import { createProfileAdapter } from './profile.js';
import type { AccountSyncServices } from './services.js';

export type AccountSyncAdapterFactory = (services: AccountSyncServices) => SyncAdapter | SyncAdapter[];

const factories: AccountSyncAdapterFactory[] = [createProfileAdapter];

export const createAccountSyncAdapters = (services: AccountSyncServices): SyncAdapter[] =>
  factories.flatMap((factory) => factory(services));
