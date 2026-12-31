import { installSkillsFromRepository } from '../../skills-catalog/install.js';
import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
export declare const createSkillsAdapter: ({ dataDir, homeDir, openCodeConfigDir }: Pick<AccountSyncServices, 'dataDir' | 'homeDir' | 'openCodeConfigDir'>, install?: typeof installSkillsFromRepository) => SyncAdapter;
