import { z } from 'zod';
import { areaIds } from '../area-maps/contracts.js';
import type { AreaMaps, AttachedMaps } from '../area-maps/runtime.js';
import type { JsonValue } from '../shared/json-values.js';
import type { Item, Pool, Profile } from './contracts.js';
import { eligibleTasks, heldResources } from './queue.js';
import type { createPoolStore, PoolPlan } from './store.js';

const named = z.object({ area: areaIds.optional().catch(undefined) });
const input = z.object({ tasks: z.array(named.catch({})).optional().catch(undefined), helper: named.optional().catch(undefined) });

export const areasNamed = (raw: JsonValue | undefined) => {
  const { tasks = [], helper } = input.safeParse(raw).data ?? {};
  return [...new Set([...tasks, helper].flatMap((task) => task?.area ?? []))];
};

const ATTACH_TIMEOUT_MS = 15_000;

const startsHere = ({ target }: Profile) => !target || target.kind === 'local';
export const areaKey = ({ directory }: Pool, { area = [] }: Item, profile: Profile) => JSON.stringify([directory, area, startsHere(profile)]);

type Store = Pick<ReturnType<typeof createPoolStore>, 'plans' | 'get'>;

function readyAreas(store: Store, elsewhere: (plan: PoolPlan) => boolean) {
  const plans = store.plans();
  const held = heldResources(plans);
  const found = new Map<string, { key: string; directory: string; ids: string[]; compare: boolean }>();
  for (const plan of plans) {
    const pool = plan.ready && !elsewhere(plan) ? store.get(plan.id) : null;
    if (!pool) continue;
    for (const { item, profile } of eligibleTasks(pool, held)) {
      if (!item.area?.length) continue;
      const key = areaKey(pool, item, profile);
      found.set(key, { key, directory: pool.directory, ids: item.area, compare: startsHere(profile) });
    }
  }
  return [...found.values()];
}

async function attachInTime(maps: AreaMaps, directory: string, ids: string[], compare: boolean): Promise<AttachedMaps> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('git did not answer in time')), ATTACH_TIMEOUT_MS);
    timer.unref?.();
  });
  try {
    return await Promise.race([maps.attach(directory, ids, compare), late]);
  } catch (error) {
    const cause = error instanceof Error ? error.message : 'git failed';
    return { text: `The area maps ${ids.join(', ')} exist but could not be read at the start: ${cause}. Read them with map.read before you search the project.`, terms: ids.map((id) => id.toLowerCase()) };
  } finally {
    clearTimeout(timer);
  }
}

export async function prepareAreas(store: Store, maps: AreaMaps, elsewhere: (plan: PoolPlan) => boolean) {
  const prepared = await Promise.all(readyAreas(store, elsewhere).map(async ({ key, directory, ids, compare }) => (
    { key, attached: await attachInTime(maps, directory, ids, compare) })));
  return new Map(prepared.map(({ key, attached }) => [key, attached]));
}
