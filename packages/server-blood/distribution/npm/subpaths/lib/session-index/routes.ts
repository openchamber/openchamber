import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/session-index/routes.js';
import type { IndexedSession } from './index.js';

type Children = ReturnType<typeof API.childLinksOf>;
const children = binding<(mode: 'children', rows: IndexedSession[], out: Children,
  hidden: Parameters<typeof API.childLinksOf>[1]) => Children>('core.indexList');
export const childLinksOf: typeof API.childLinksOf = (index, hidden) => children('children', Array.from(index.entries()), new Map(), hidden);
export const registerSessionIndexRoutes: typeof API.registerSessionIndexRoutes = (app, index, hidden) => {
  app.get('/api/openchamber/session-index/children', async (_req, res) => {
    if (index.state() !== 'ready' || !await index.whenSettled()) {
      res.status(503).json({ state: index.state() });
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.json({ children: Object.fromEntries(childLinksOf(index, hidden)) });
  });
};
