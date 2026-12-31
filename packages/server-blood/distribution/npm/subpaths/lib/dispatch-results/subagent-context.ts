import { binding } from '../../native.js';
import { asNonEmptyString } from '../shared/guards.js';
import { reportContext } from './context.js';
import type { createSubagentContextCallback as Create } from '../../../contracts/lib/dispatch-results/subagent-context.js';

export const SUBAGENT_CONTEXT_HOOK = binding<() => string>('dispatch.hook')();
export const createSubagentContextCallback: typeof Create = ({ client, resolveDirectory }) => {
  const read = async (sessionID: string) => {
    const api = client(await resolveDirectory(sessionID) ?? '');
    const page = await api.message.list({ sessionID, limit: 50, order: 'desc' }, { signal: AbortSignal.timeout(1000) });
    return reportContext(api, sessionID, [{ type: 'idle', id: 'now' }, ...page.data], 'now', 50);
  };
  return {
    registerRoutes(app, express, authorize) {
      app.post<{ sessionID?: unknown }>('/api/openchamber/agent-tool/subagent-context', express.json({ limit: '16kb' }), async (req, res) => {
        if (!authorize(req)) return res.status(401).json({ error: 'Unauthorized' });
        const id = asNonEmptyString(req.body?.sessionID);
        const line = id ? await read(id).catch(() => null) : null;
        return res.json({ line: line ?? null });
      });
    },
  };
};
