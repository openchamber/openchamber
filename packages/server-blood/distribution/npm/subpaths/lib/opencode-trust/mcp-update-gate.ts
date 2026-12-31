import type { registerMcpUpdateTrustGate as Register } from '../../../contracts/lib/opencode-trust/mcp-update-gate.js';
import type { McpEntryUpdate } from './contracts.js';

export const registerMcpUpdateTrustGate: typeof Register = (app, { openCodeTrust, resolveOptionalProjectDirectory }) => {
  app.use<McpEntryUpdate, { name: string }>('/api/config/mcp/:name', async (req, res, next) => {
    if (req.method !== 'POST' && req.method !== 'PATCH') return next();
    try {
      const { directory, requestedDirectory } = await resolveOptionalProjectDirectory(req);
      if (!directory || !requestedDirectory) return next();
      if (req.method === 'PATCH') {
        const blocked = await openCodeTrust.refusalForMcpUpdate(requestedDirectory, req.params.name, req.body, directory);
        if (blocked) {
          res.status(blocked.status).json(blocked.body);
          return;
        }
      }
      const record = await openCodeTrust.trackMcpWrite(requestedDirectory, req.params.name, req.body);
      if (record) res.once('finish', () => { if (res.statusCode < 400) void record(); });
      next();
    } catch (error) {
      next(error);
    }
  });
};
