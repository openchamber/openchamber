import {
  MENTIONS_IDLE_MS, MENTIONS_ITEMS_MAX, MENTIONS_RESOLVE_PATH, MENTIONS_RESOLVE_TIMEOUT_MS,
  MENTIONS_SEARCH_PATH, MENTIONS_SEARCH_TIMEOUT_MS, MENTION_TEXT_MAX,
} from '@openchamber/sdk';
import { mentionItemSchema, mentionsResolveResultSchema } from '@openchamber/sdk/schemas';
import { guestFeature } from '../../guest-feature.js';
import { proxyGuestServiceRequest } from './service.js';
import { isJsonObject } from './input-guards.js';
import type { GuestRecord, JsonValue } from './contracts.js';
import type * as API from '../../../contracts/lib/guests/mentions.js';

export const isMentionGuest = (guest: GuestRecord) => guestFeature(guest, 'service');
type Search = Parameters<typeof API.searchGuestMentions>[0];
type Resolve = Parameters<typeof API.resolveGuestMention>[0];
function target(guest: Resolve['guest'], persistPath: string) {
  return { guestId: guest.id, guestName: guest.name, packageRoot: guest.packageRoot, service: guest.service,
    granted: guest.capabilityGrants, persistPath, method: 'POST', idleStopMs: guest.service.keepRunning ? undefined : MENTIONS_IDLE_MS };
}
function payload(answer: Awaited<ReturnType<typeof proxyGuestServiceRequest>>): JsonValue | undefined {
  if (answer.status !== 200) return undefined;
  try { return JSON.parse(answer.body); }
  catch { return undefined; }
}
export async function searchGuestMentions({ guests, query, directory, persistPath, signal, callService = proxyGuestServiceRequest }: Search) {
  const eligible = guests.filter((item): item is Resolve['guest'] & { mentions: NonNullable<GuestRecord['mentions']> } =>
    !!item.mentions && !!item.service && isMentionGuest(item));
  const results = await Promise.all(eligible.map(async guest => {
    try {
      const response = payload(await callService({ ...target(guest, persistPath), path: MENTIONS_SEARCH_PATH,
        body: JSON.stringify({ query, directory }), timeoutMs: MENTIONS_SEARCH_TIMEOUT_MS, responseMax: 256000, signal }));
      if (!isJsonObject(response) || !Array.isArray(response.items)) return [];
      return response.items.slice(0, MENTIONS_ITEMS_MAX).flatMap(item => {
        const parsed = mentionItemSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      });
    } catch { return []; }
  }));
  return eligible.flatMap((guest, index) => {
    const items = results[index];
    return items?.length ? [{ guestId: guest.id, label: guest.mentions.label, items }] : [];
  });
}
export async function resolveGuestMention({ guest, id, persistPath, callService = proxyGuestServiceRequest }: Resolve) {
  const answer = await callService({ ...target(guest, persistPath), path: MENTIONS_RESOLVE_PATH, body: JSON.stringify({ id }),
    timeoutMs: MENTIONS_RESOLVE_TIMEOUT_MS, responseMax: MENTION_TEXT_MAX * 6 + 1024 });
  const result = mentionsResolveResultSchema.safeParse(payload(answer));
  if (result.success) return result.data.text;
  throw Object.assign(new Error('The service gave no text for this row.'), { code: 'MENTION_FAILED' });
}
