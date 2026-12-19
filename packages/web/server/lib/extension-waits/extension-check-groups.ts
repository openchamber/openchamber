import type { WaitContribution } from '@openchamber/sdk';
import type { GuestRecord } from '../guests/contracts.js';
import type { Wait } from './wait-file.js';

export type WaitProvider = GuestRecord & { waits: WaitContribution[] };

export const groupExtensionChecks = (
  due: Wait[],
  providers: Map<string, WaitProvider>,
  sourceOf: (wait: Wait) => string,
  defer: (wait: Wait, guest: WaitProvider) => boolean,
) => {
  const groups = new Map<string, { guest: WaitProvider; type: WaitContribution; waits: Wait[] }>();
  const unavailable: Wait[] = [];
  const dropped: Wait[] = [];
  for (const wait of due) {
    const guest = wait.guestId === null ? undefined : providers.get(wait.guestId);
    const type = guest?.waits.find((entry) => entry.id === wait.type);
    if (!guest) unavailable.push(wait);
    else if (!type) dropped.push(wait);
    else if (!defer(wait, guest)) {
      const key = sourceOf(wait);
      let group = groups.get(key);
      if (!group) {
        group = { guest, type, waits: [] };
        groups.set(key, group);
      }
      group.waits.push(wait);
    }
  }
  return { groups, unavailable, dropped };
};
