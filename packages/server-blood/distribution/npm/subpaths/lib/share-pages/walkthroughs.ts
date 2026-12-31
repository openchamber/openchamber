import { createHash } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { deriveShareKeys, DOCUMENT_AAD, fromBase64Url, generateLinkKey, generatePin, sealJson, toBase64Url } from './crypto.js';
import { createJsonFile } from './json-file.js';
import { isRelayBaseAllowed, isSharingAvailable } from './relay-client.js';
import type * as Publications from '../../../contracts/lib/share-pages/walkthroughs.js';
import type { ShareState } from '../../../contracts/lib/share-pages/relay-client.js';

const id = z.string().regex(/^[\w-]{22}$/);
const access = z.enum(['pin', 'public']);
const created = z.object({ id, url: z.string().url() });
const publication = created.extend({
  access, expiresAt: z.number(), base: z.string(), key: z.string(), pin: z.string().nullable(), title: z.string(),
});
const document = z.object({ title: z.string().max(2048), html: z.string().min(1) });
const target = z.object({ scope: z.string().min(1).max(16384) });
const request = z.discriminatedUnion('action', [
  z.object({ action: z.literal('read') }),
  document.extend({ action: z.literal('create'), access, hours: z.literal([1, 24, 168]) }),
  document.extend({ action: z.literal('update'), id }),
  z.object({ action: z.literal('revoke'), id }),
]);
type Entry = z.infer<typeof publication>;
type Input = z.infer<typeof request>;
type Decision = 'absent' | 'open' | 'locked' | 'remove' | 'failed' | 'unavailable' | 'conflict' | 'create' | 'update' | 'revoke';
const action = binding<(entry: Entry | undefined, input: Input, result?: ShareState | null) => Decision>('account.publicationAction');
const valid = binding<(url: URL, id: string, base: string) => boolean>('account.publicationUrl');
const lookup = binding<(entries: Record<string, Entry>, key: string, now: () => number) => Entry | undefined>('account.publicationRecord');
const view = ({ id, title, access, expiresAt, url, key, pin }: Entry, locked = false) =>
  ({ id, title, access, expiresAt, url: `${url}#${key}`, pin, locked });
function allow(base: string) {
  if (!isSharingAvailable() || !isRelayBaseAllowed(base)) {
    throw new OpenChamberControlError('Sharing unavailable', 403, { code: 'enterprise_mode' });
  }
}
export const parsePublicationRequest: typeof Publications.parsePublicationRequest = body => {
  const scope = target.safeParse(body);
  const input = request.safeParse(body);
  if (!scope.success || !input.success) throw new OpenChamberControlError('Invalid publication request', 400);
  return { scope: scope.data.scope, input: input.data };
};
export const createWalkthroughPublications: typeof Publications.createWalkthroughPublications = options => {
  const { relay, now = Date.now, resolveRelayBase } = options;
  const file = createJsonFile(options, 'walkthroughs.json', z.record(z.string(), publication), () => ({}));
  const busy = new Set<string>();
  const conflict = () => new OpenChamberControlError('Publication changed', 409);
  return async ({ scope, input }) => {
    const key = createHash('sha256').update(scope).digest('hex');
    if (busy.has(key)) throw conflict();
    busy.add(key);
    try {
      const current = await file.update(entries => lookup(entries, key, now));
      const base = current?.base ?? await resolveRelayBase();
      allow(base);
      if (input.action === 'read') {
        if (!current) return null;
        const [state] = await relay.states(base, [current.id]);
        const decision = action(current, input, state);
        if (decision === 'unavailable') throw new OpenChamberControlError('Status unavailable', 502);
        if (decision !== 'remove') return view(current, decision === 'locked');
      } else if (action(current, input) === 'conflict') throw conflict();
      if (input.action === 'revoke' || input.action === 'read') {
        if (input.action === 'revoke' && action(current, input, await relay.close(base, input.id) ?? null) !== 'remove') {
          throw new OpenChamberControlError('Could not revoke publication', 502);
        }
        await file.update(entries => { delete entries[key]; });
        return null;
      }
      const link = current ? fromBase64Url(current.key) : generateLinkKey();
      const pin = current ? current.pin : input.action === 'create' && input.access === 'pin' ? generatePin() : null;
      const { encKey, authHash } = await deriveShareKeys(link, pin ?? 'openchamber-public-walkthrough-v1');
      const blob = await sealJson(encKey, { v: 1, title: input.title, html: input.html }, DOCUMENT_AAD);
      if (blob.length > 33554432) throw new OpenChamberControlError('Document too large', 413);
      allow(base);
      const save = async (entry: Entry) => {
        await file.update(entries => { entries[key] = entry; });
        return view(entry);
      };
      if (input.action === 'update') {
        if (!current) throw conflict();
        const response = await relay.update(base, input.id, blob);
        if (!z.object({ id: z.literal(input.id) }).safeParse(response).success) throw conflict();
        return await save({ ...current, title: input.title });
      }
      const expiresAt = now() + input.hours * 3600000;
      const result = created.parse(await relay.publish(base, blob, { access: input.access, expiresAt, authHash }));
      try {
        if (!valid(new URL(result.url), result.id, base)) throw new OpenChamberControlError('Invalid publication URL', 502);
        return await save({ ...result, access: input.access, title: input.title, expiresAt, base, key: toBase64Url(link), pin });
      } catch (error) {
        if (isRelayBaseAllowed(base)) await relay.close(base, result.id).catch(() => null);
        throw error;
      }
    } finally { busy.delete(key); }
  };
};
