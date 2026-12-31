import type { Application } from '../shared/http-contracts.js';
import type { createProjectDirectoryRuntime } from '../projects/project-directory-runtime.js';
import type { OpenCodeTrust } from './contracts.js';
interface McpUpdateTrustGateDependencies extends Pick<ReturnType<typeof createProjectDirectoryRuntime>, 'resolveOptionalProjectDirectory'> {
    openCodeTrust: Pick<OpenCodeTrust, 'refusalForMcpUpdate' | 'trackMcpWrite'>;
}
export declare const registerMcpUpdateTrustGate: (app: Application, { resolveOptionalProjectDirectory, openCodeTrust }: McpUpdateTrustGateDependencies) => void;
export {};
