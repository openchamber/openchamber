import type { Application } from '../shared/http-contracts.js';
import type { SessionProjectDependencies } from './contracts.js';
export declare const registerSessionProjectRoutes: (app: Application, { validateDirectoryPath, openCodeTrust, registerSessionProject, resolveSessionDirectory, moveSession, emitWorktreeChanged, linkedWorktreeRoot, }: SessionProjectDependencies) => void;
