import type { Application } from '../shared/http-contracts.js';
import type { createProjectDirectoryRuntime } from '../projects/project-directory-runtime.js';
import type { OpenCodeConfigLayer } from '../opencode/config-files.js';
import type { OpenCodeTrust } from './contracts.js';

interface McpUpdateTrustGateDependencies extends Pick<ReturnType<typeof createProjectDirectoryRuntime>, 'resolveOptionalProjectDirectory'> {
  openCodeTrust: Pick<OpenCodeTrust, 'refusalForMcpUpdate' | 'trackMcpWrite'>;
}

export const registerMcpUpdateTrustGate = (app: Application, { resolveOptionalProjectDirectory, openCodeTrust }: McpUpdateTrustGateDependencies) => {
  app.use<OpenCodeConfigLayer | null | undefined, { name: string }>('/api/config/mcp/:name', async (req, res, next) => {
    if (req.method !== 'PATCH' && req.method !== 'POST') return next();
    try {
      const { directory, requestedDirectory } = await resolveOptionalProjectDirectory(req);
      if (!directory || !requestedDirectory) return next();
      const refusal = req.method === 'PATCH'
        ? await openCodeTrust.refusalForMcpUpdate(requestedDirectory, req.params.name, req.body, directory)
        : null;
      if (refusal) {
        res.status(refusal.status).json(refusal.body);
        return;
      }
      const recordWrite = await openCodeTrust.trackMcpWrite(requestedDirectory, req.params.name, req.body);
      if (recordWrite) {
        res.once('finish', () => {
          if (res.statusCode < 400) void recordWrite();
        });
      }
      next();
    } catch (error) {
      next(error);
    }
  });
};
