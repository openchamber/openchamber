import { binding } from '../../native.js';
import { SpaceError } from './errors.js';
import * as labels from './labels.js';
import { transferErrorProperty as field } from './code-transfer.js';
import type {
  createSpaceManager as Create, SpacePlace, SpaceSpec, SpaceTarget, RememberedSpace,
} from '../../../contracts/lib/spaces/manager.js';
export type {
  PlaceSpace, SpaceSpec, SpacePlace, RememberedSpace, SpaceTarget, SpaceManagerOptions,
} from '../../../contracts/lib/spaces/manager.js';

export const PLACE_RETRY_BASE_MS = 15000;
export const PLACE_RETRY_CAP_MS = 300000;
const retryAt = binding<(failures: number, now: number) => number>('isolated.retryAt');
const specFor = binding<(api: typeof labels, id: string, name: string, project: string, now: () => Date) => SpaceSpec>('isolated.spec');
const offline = binding<(entry: RememberedSpace, state: 'unreachable') => RememberedSpace & {
  state: string; stoppedIdle: boolean; gatekeeperRunning: boolean; orphans: never[]; damaged: boolean; missing: never[];
}>('isolated.placeState');
type Manager = ReturnType<typeof Create>;

export const createSpaceManager: typeof Create = ({ registry, locate = async () => null, recall = async () => [], now = () => new Date() }) => {
  const failures = new Map<string, { count: number; until: number; cause: unknown }>();
  const required = (id?: string) => {
    const place = registry.get(id);
    if (!place) throw new SpaceError('place_not_found', `There is no place named '${id}'. Pick a configured place.`);
    return place;
  };
  async function list(place: SpacePlace) {
    const previous = failures.get(place.id);
    if (previous && now().getTime() < previous.until) throw previous.cause;
    try {
      const entries = await place.list();
      failures.delete(place.id);
      return entries;
    } catch (cause) {
      const count = (failures.get(place.id)?.count ?? 0) + 1;
      failures.set(place.id, { count, cause, until: retryAt(count, now().getTime()) });
      throw cause;
    }
  }
  async function placeOf(key: string) {
    labels.requireSpaceId(key);
    const saved = await locate(key);
    if (saved !== null) {
      const place = registry.get(saved);
      if (!place) throw new SpaceError('place_not_found', `The place ${saved} this space was made on is no longer configured.`);
      return place;
    }
    let first: unknown;
    for (const place of registry.list()) {
      try { if ((await list(place)).some(item => item.id === key)) return place; }
      catch (error) { first ??= error; }
    }
    throw first || new SpaceError('space_not_found', `There is no space ${key} on any place`);
  }
  const target = ({ placeId, spaceId }: SpaceTarget) => placeId === undefined ? placeOf(spaceId) : required(placeId);
  const createSpace: Manager['createSpace'] = async ({ placeId, id = labels.createSpaceId(), name, projectDirectory, onStep, startConfig = null }) => {
    const place = required(placeId);
    const spec = specFor(labels, id, name, projectDirectory, now);
    await place.create(spec, { onStep, startConfig });
    const discard = async () => {
      try { return await place.remove(spec.id); }
      catch (error) { return { removed: [], failed: [{ kind: 'space', name: spec.id, message: field(error, 'message') }] }; }
    };
    let problems;
    try { problems = await place.verify(spec.id); }
    catch (cause) {
      const removal = await discard();
      const error = new SpaceError(field(cause, 'code') ?? 'space_verification_failed',
        `The space was removed because it could not be verified. ${field(cause, 'message')}`, { removal });
      error.cause = cause;
      throw error;
    }
    if (problems.length) {
      const removal = await discard();
      throw new SpaceError('space_verification_failed',
        `The space was removed because it does not match the requested restrictions: ${problems.map(p => p.message).join('; ')}`,
        { violations: problems, removal });
    }
    return { placeId: place.id, ...spec };
  };
  const listSpaces: Manager['listSpaces'] = async ({ placeId }) => {
    const place = required(placeId);
    return (await list(place)).map(entry => ({ placeId: place.id, ...entry }));
  };
  const listAllSpaces: Manager['listAllSpaces'] = async () => {
    const result: Awaited<ReturnType<Manager['listAllSpaces']>> = { spaces: [], unavailable: [] };
    const history = recall();
    const known = new Set<string>();
    function unavailable(placeId: string, failure: unknown, saved: RememberedSpace[]) {
      result.unavailable.push({ placeId, failure });
      for (const item of saved) if (item.placeId === placeId) result.spaces.push(offline(item, 'unreachable'));
    }
    for (const { id } of registry.list()) {
      known.add(id);
      try { result.spaces.push(...await listSpaces({ placeId: id })); }
      catch (failure) { unavailable(id, failure, await history); }
    }
    const saved = await history;
    for (const { placeId } of saved) {
      if (known.has(placeId)) continue;
      known.add(placeId);
      unavailable(placeId, new SpaceError('place_not_found', `The place ${placeId} these spaces were made on is no longer configured.`), saved);
    }
    return result;
  };
  return {
    createSpace, listSpaces, listAllSpaces,
    stopSpace: async input => (await target(input)).stop(input.spaceId),
    startSpace: async input => (await target(input)).start(input.spaceId),
    async removeSpace(input) {
      const result = await (await target(input)).remove(input.spaceId);
      if (result.failed.length) throw new SpaceError('space_remove_incomplete',
        `Could not remove: ${result.failed.map(({ kind, name }) => `${kind} ${name}`).join(', ')}`, result);
      return result;
    },
    placeOf,
    exec: async (id, argv, options) => (await placeOf(id)).exec(id, argv, options),
    execArgv: async id => (await placeOf(id)).execArgv(id),
    connect: async id => (await placeOf(id)).connect(id),
    verify: async id => (await placeOf(id)).verify(id),
  };
};
