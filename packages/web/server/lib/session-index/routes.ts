import type { Application } from '../shared/http-contracts.js';
import type { SessionIndex } from './index.js';

interface ChildLink {
  parentID: string;
  directory: string;
  kind: string | null;
  archived: boolean;
}

export const childLinksOf = (index: Pick<SessionIndex, 'entries'>, isHidden: (sessionID: string) => boolean) => {
  const links = new Map<string, ChildLink>();
  for (const entry of index.entries()) {
    if (!entry.parentID || entry.hidden || isHidden(entry.id)) continue;
    links.set(entry.id, { parentID: entry.parentID, directory: entry.directory, kind: entry.kind, archived: entry.archived !== null });
  }
  return links;
};

export const registerSessionIndexRoutes = (app: Application, index: SessionIndex, isHidden: (sessionID: string) => boolean) => {
  app.get('/api/openchamber/session-index/children', async (_req, res) => {
    if (index.state() !== 'ready' || !(await index.whenSettled())) {
      res.status(503).json({ state: index.state() });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ children: Object.fromEntries(childLinksOf(index, isHidden)) });
  });
};
