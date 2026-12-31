import { binding } from '../../native.js';
import { isSquadSession, sessionOwnerId } from '../session-lineage.js';
import { keepNewest } from './push-tags.js';
import type { createSessionParents as Factory } from '../../../contracts/lib/notifications/session-parents.js';

type Parents = Map<string, { parentID: string | null; at: number }>;
type Event = Parameters<ReturnType<typeof Factory>['parentIdFromEvent']>[0];
const fromEvent = binding<(event: Event, owner: typeof sessionOwnerId) => string | null | undefined>('account.parentEvent');
const cached = binding<(parents: Parents, key: string) => string | null | undefined>('account.parentCached');
const squadKey = (id: string, space: string | null) => `${space || ''}\0${id}`;
const parentKey = (id: string, dir: string | undefined, space: string | null) => `${space || ''}\0${dir || ''}\0${id}`;
export const createSessionParents: typeof Factory = read => {
  const parents: Parents = new Map();
  const workers = new Map<string, true>();
  const parentIdFromEvent = (event: Event) => fromEvent(event, sessionOwnerId);
  function remember(id: string, space: string | null, record: Parameters<typeof isSquadSession>[0]) {
    if (!isSquadSession(record)) return;
    workers.set(squadKey(id, space), true);
    keepNewest(workers, 5000);
  }
  const parentIdOf: ReturnType<typeof Factory>['parentIdOf'] = async (id, dir, space) => {
    if (!id) return undefined;
    const key = parentKey(id, dir, space);
    const previous = cached(parents, key);
    if (previous !== undefined) return previous;
    const record = await read(id, dir, space);
    if (!record) return undefined;
    const parentID = sessionOwnerId(record);
    remember(id, space, record);
    parents.set(key, { parentID, at: Date.now() });
    return parentID;
  };
  return {
    parentIdOf, parentIdFromEvent,
    observe(event, id, dir, space) {
      if (event.type === 'session.created') remember(id, space, event.properties?.info);
      const parentID = parentIdFromEvent(event);
      if (parentID !== undefined) parents.set(parentKey(id, dir, space), { parentID, at: Date.now() });
    },
    async isSquadWorker(id, dir, space) {
      const key = squadKey(id, space);
      if (!workers.has(key)) await parentIdOf(id, dir, space);
      return workers.has(key);
    },
  };
};
