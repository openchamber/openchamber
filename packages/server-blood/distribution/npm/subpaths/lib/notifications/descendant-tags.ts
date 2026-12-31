import { binding } from '../../native.js';
import { sessionParentId } from '../session-lineage.js';
import type { createDescendantTagClearing as Factory } from '../../../contracts/lib/notifications/descendant-tags.js';

type Claims = Parameters<typeof Factory>[0]['pushTags']['open'];
const snapshot = binding<(open: Claims, id: string, space: string | null, lookup: (id: string) => string | null) =>
  Claims>('account.descendantClaims');
const matching = binding<(claims: Claims, found: Set<string>, missing: Set<string>) =>
  Array<Parameters<Claims['get']>[0]>>('account.descendantTags');
export const createDescendantTagClearing: typeof Factory = ({ pushTags, getSpacesHost, readRecord }) => async root => {
  const index = getSpacesHost()?.index;
  const lookup = (id: string) => index?.claimedBy(id) ?? null;
  const space = lookup(root);
  const claims = snapshot(pushTags.open, root, space, lookup);
  if (!claims.size) return;
  const signal = AbortSignal.timeout(2000);
  const reads = new Map<string, Promise<string | null>>();
  const found = new Set<string>();
  const missing = new Set<string>();
  function parent(id: string) {
    const pending = reads.get(id);
    if (pending) return pending;
    const load = readRecord(id, undefined, space, signal, () => missing.add(id))
      .then(record => record?.id === id ? sessionParentId(record) : null);
    reads.set(id, load);
    return load;
  }
  async function visit(id: string) {
    const seen = new Set<string>();
    let current: string | null = id;
    while (current && !signal.aborted && !seen.has(current)) {
      if (current === root) { found.add(id); break; }
      seen.add(current);
      current = await parent(current);
    }
  }
  const ids = [...new Set(Array.from(claims.values(), claim => claim.sessionId))];
  for (let i = 0; i < ids.length && !signal.aborted; i += 8) await Promise.all(ids.slice(i, i + 8).map(visit));
  pushTags.clear(matching(claims, found, missing), claims);
};
