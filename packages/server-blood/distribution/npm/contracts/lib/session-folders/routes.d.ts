import { type SessionFoldersStore } from './store.js';
import type { SessionFoldersApp, SessionFoldersDependencies } from './contracts.js';
export declare const registerSessionFoldersRoutes: (app: SessionFoldersApp, dependencies: SessionFoldersDependencies | {
    store: SessionFoldersStore;
}) => void;
