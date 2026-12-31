import type { MachineSessions, SessionFolder, StoredFolderSnapshot } from '../../session-folders/contracts.js';
import type { IndexedSession, SessionIndexChange, SessionIndexState } from '../../session-index/index.js';
import type { ItemBody } from '../contracts.js';
export declare const MACHINE_SESSIONS_COMPONENT = "sessions";
export type MachineSessionsIndex = {
    state: () => SessionIndexState;
    entries: () => Iterable<IndexedSession>;
    subscribe: (listener: (change?: SessionIndexChange) => void) => () => void;
};
export type MachineIdentity = () => Promise<MachineSessions['machine']>;
export type ProjectWorktrees = (directory: string) => Promise<readonly string[]>;
export declare const machineSessionsItem: (value: MachineSessions) => ItemBody;
export declare const ownFolderMembers: (folders: readonly SessionFolder[], deviceId: string) => Set<string>;
export declare const ownMachineSessions: (snapshot: StoredFolderSnapshot, directories: readonly string[], entries: Iterable<IndexedSession>, deviceId: string, machine: MachineSessions['machine'], worktreesOf: ProjectWorktrees) => Promise<Map<string, MachineSessions>>;
