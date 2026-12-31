import { routeInputFields } from './route-inputs.js';
import { binding } from '../../native.js';
import { readConfigLayers } from './config-files.js';
import { compactionUpdateSchema, parseWebSearchSelection } from './config-v2.js';
import { videoModelUpdateSchema } from './video-model-config.js';
import { applyExperimentalFlag } from './experimental-flag-apply.js';
import * as settings from './websearch-config.js';
import type { registerBehaviorConfigRoutes as Register } from '../../../contracts/lib/opencode/behavior-config-routes.js';
import type { Request, Response } from '../shared/http-contracts.js';

const io = { ...settings, readConfigLayers, compactionUpdateSchema, videoModelUpdateSchema, parseWebSearchSelection };
const run = binding<(ports: typeof io, op: string, req: Request, res: Response, extra?: unknown, state?: unknown) => Response>('config.behavior');
export const registerBehaviorConfigRoutes: typeof Register = (app, resolveProjectDirectory, clientFor) => {
  const search = (op: 'read' | 'write') => async (req: Request, res: Response) => {
    try {
      const selection = op === 'write' ? parseWebSearchSelection(routeInputFields(req.body)?.selection) : undefined;
      if (req.query.scope === 'machine' || (op === 'write' && (!req.query.directory || selection === undefined))) {
        return run(io, op, req, res, null, selection);
      }
      const { directory } = await resolveProjectDirectory(req);
      if (op === 'read' && req.query.view === 'selection' && (!req.query.directory || directory)) {
        const source = settings.getWebSearchSource(directory || null);
        return run(io, 'selection', req, res, source, await clientFor(directory || null).config.get());
      }
      return run(io, op, req, res, directory || null, selection);
    } catch (error) { return run(io, 'error', req, res, op, error); }
  };
  app.get('/api/config/websearch', search('read'));
  app.put('/api/config/websearch', search('write'));
  const sync = (op: string) => (req: Request, res: Response) => {
    try { return run(io, op, req, res); }
    catch (error) { return run(io, 'error', req, res, op, error); }
  };
  app.put('/api/config/warming', sync('warming'));
  for (const [path, flag] of [['skill-mcp', 'mcp_skills'], ['mcp-apps', 'mcp_apps']] as const) {
    app.get(`/api/config/${path}`, sync(flag));
    app.put(`/api/config/${path}`, async (req, res) => {
      try {
        const enabled = routeInputFields(req.body)?.enabled;
        if (typeof enabled !== 'boolean') return run(io, 'invalid', req, res);
        const { changed, path: file } = settings.setExperimentalFlag(flag, enabled);
        if (changed) await applyExperimentalFlag(clientFor, file, flag, enabled).catch(error => console.warn(`OpenCode applies ${flag} on its next start:`, error));
        return res.json({ success: true, changed });
      } catch (error) { return run(io, 'error', req, res, `save ${flag}`, error); }
    });
  }
  app.get('/api/config/video-model', sync('video'));
  app.put('/api/config/video-model', sync('saveVideo'));
  app.put('/api/config/compaction', sync('compaction'));
};
