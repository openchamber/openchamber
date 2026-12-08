import { registerDevServerRoutes } from '../dev-servers/routes.js';
import type { Application } from '../shared/http-contracts.js';

export function registerMachineActivityRoutes(app: Application, discovery: Parameters<typeof registerDevServerRoutes>[1]) {
  registerDevServerRoutes(app, discovery);
  app.get('/api/heavy-runs', async (_req, res) => {
    const { openHeavyRuns } = await import('../heavy-runs/queue.js');
    const queue = openHeavyRuns({ timeout: 0 });
    try { res.set('Cache-Control', 'no-store').json({ capacity: queue.capacity(), runs: queue.list() }); }
    finally { queue.close(); }
  });
}
