import { relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { binding } from '../../native.js';
import { withSessionLocation } from '../openchamber-sessions/session-location-gate.js';
import { isInsideOrSameDirectory } from './repository-paths.js';
import type { IntegrateSessionsMove } from '../../../contracts/lib/git/integrate-sessions.js';
export type { IntegrateSessionsMove };

type Contract = typeof import('../../../contracts/lib/git/integrate-sessions.js');
type Session = { id: string; directory: string; root: string };
const inside = binding<(items: unknown, roots: readonly string[], match: typeof isInsideOrSameDirectory) => Session[]>('git.integrateSessions');
const moved = binding<(ids: Set<string>, remaining: Session[], target: string | null) => IntegrateSessionsMove>('git.integrateMove');
let configured: Parameters<Contract['configureIntegrateSessions']>[0] = null;
let resume: ((path: string) => void) | undefined;
export const onIntegrateSessionsReady: Contract['onIntegrateSessionsReady'] = callback => { resume = callback; };
export const configureIntegrateSessions: Contract['configureIntegrateSessions'] = next => {
  configured = next;
  void next?.listProjects().then(projects => projects.forEach(path => resume?.(path)), () => undefined);
};
export const listIntegrateProjects = async () => configured ? configured.listProjects() : [];
const projectList = z.object({ projects: z.array(z.object({ path: z.string().min(1) })).catch([]) }).catch({ projects: [] });
export const readProjectPaths: Contract['readProjectPaths'] = read => async () =>
  projectList.parse(await read()).projects.map(item => item.path);
const bounded = () => ({ signal: AbortSignal.timeout(10_000) });

export const moveSessionsOut: Contract['moveSessionsOut'] = async (roots, destinationOf, reachable) => {
  const handled = new Set<string>();
  if (!configured) return moved(handled, [], null);
  const { session } = configured.client();
  const deadline = Date.now() + 20_000;
  const requests = new Map<string, number>();
  let destination = null;
  for (;;) {
    const items: Session[] = [];
    let cursor: string | undefined;
    do {
      const page = await session.list(cursor ? { cursor } : { limit: 200 }, bounded());
      items.push(...inside(page.data, roots, isInsideOrSameDirectory));
      cursor = page.cursor.next ?? undefined;
    } while (cursor);
    if (!items.length || Date.now() >= deadline) return moved(handled, items, destination);
    const active = await session.active(bounded());
    for (const { id, root, directory } of items) {
      handled.add(id);
      if (Date.now() - (requests.get(id) ?? 0) < 4000) continue;
      const target = await destinationOf(relative(root, directory));
      destination = target;
      await reachable();
      if (Object.hasOwn(active, id)) {
        await session.interrupt({ sessionID: id }, bounded()).catch(() => undefined);
      } else {
        requests.set(id, Date.now());
        await withSessionLocation(id, () => session.move({ sessionID: id, directory: target }, bounded()))
          .catch(error => console.warn(`Failed to move session ${id} out of the temporary checkout:`, error instanceof Error ? error.message : error));
      }
    }
    await delay(250);
  }
};
