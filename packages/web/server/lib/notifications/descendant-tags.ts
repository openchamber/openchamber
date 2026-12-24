import { sessionParentId } from '../session-lineage.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
import type { createPushTags, PushClaim } from './push-tags.js';
import type { TriggerSourceDependencies } from './trigger-source.js';

interface DescendantTagDependencies {
  pushTags: Pick<ReturnType<typeof createPushTags>, 'open' | 'clear'>;
  getSpacesHost: NonNullable<TriggerSourceDependencies['getSpacesHost']>;
  readRecord: (sessionId: string, directory: string | undefined, spaceId: string | null, signal: AbortSignal, onNotFound: () => void) => Promise<JsonObject | null>;
}

export const createDescendantTagClearing = ({ pushTags, getSpacesHost, readRecord }: DescendantTagDependencies) => {
  return async (sessionId: string) => {
    const spaceIndex = getSpacesHost()?.index;
    const spaceId = spaceIndex?.claimedBy(sessionId) ?? null;
    const claims = new Map<JsonValue, PushClaim>();
    for (const [tag, claim] of pushTags.open) {
      if (claim.sessionId !== sessionId && (claim.nid || claim.nativeNid)
        && (claim.spaceId ?? spaceIndex?.claimedBy(claim.sessionId) ?? null) === spaceId) {
        claims.set(tag, { ...claim });
      }
    }
    if (claims.size === 0) return;

    const signal = AbortSignal.timeout(2000);
    const parents = new Map<string, Promise<string | null>>();
    const missing = new Set<string>();
    const isDescendant = async (id: string) => {
      const seen = new Set<string>();
      let current: string | null = id;
      while (current && !seen.has(current) && !signal.aborted) {
        if (current === sessionId) return true;
        seen.add(current);
        let pendingParent = parents.get(current);
        if (!pendingParent) {
          const childId: string = current;
          pendingParent = readRecord(childId, undefined, spaceId, signal, () => missing.add(childId))
            .then((child) => child && child.id === childId ? sessionParentId(child) : null);
          parents.set(current, pendingParent);
        }
        current = await pendingParent;
      }
      return false;
    };
    const candidates = [...new Set([...claims.values()].map(({ sessionId: id }) => id))];
    const descendants = new Set<string>();
    for (let offset = 0; offset < candidates.length && !signal.aborted; offset += 8) {
      await Promise.all(candidates.slice(offset, offset + 8).map(async (id) => {
        if (await isDescendant(id)) descendants.add(id);
      }));
    }
    pushTags.clear([...claims].filter(([, claim]) => descendants.has(claim.sessionId) || missing.has(claim.sessionId)).map(([tag]) => tag), claims);
  };
};
