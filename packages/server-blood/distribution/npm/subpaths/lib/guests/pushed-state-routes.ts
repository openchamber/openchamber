import { listInstalledGuests } from './catalog.js';
import { mayGuestShowMarks } from './marks.js';
import type * as API from '../../../contracts/lib/guests/pushed-state-routes.js';

export const registerGuestPushedStateRoutes: typeof API.registerGuestPushedStateRoutes = (app, { persistPath, marks }) => {
  app.get(/^\/api\/guests\/marks$/, async (_req, res) => {
    try {
      const active = (await listInstalledGuests({ persistPath })).filter(mayGuestShowMarks);
      res.json({ marks: active.flatMap(({ id: guestId }) =>
        marks.list(guestId).map(({ target, mark }) => ({ guestId, target, mark }))) });
    } catch (error) {
      console.error('Failed to list extension marks:', error);
      res.status(500).json({ error: 'Failed to list extension marks' });
    }
  });
};
