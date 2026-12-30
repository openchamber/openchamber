import { createHash } from 'node:crypto';
import { z } from 'zod';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { Request } from '../shared/http-contracts.js';
import type { ShareStoreOptions } from './contracts.js';
import { deriveShareKeys, DOCUMENT_AAD, fromBase64Url, generateLinkKey, generatePin, sealJson, toBase64Url } from './crypto.js';
import { createJsonFile } from './json-file.js';
import { isRelayBaseAllowed, isSharingAvailable, type createShareRelayClient } from './relay-client.js';

const id = z.string().regex(/^[\w-]{22}$/);
const access = z.enum(['pin', 'public']);
const publication = z.object({
  id, access, expiresAt: z.number(), url: z.string().url(), base: z.string(),
  key: z.string(), pin: z.string().nullable(), title: z.string(),
});
const document = z.object({ title: z.string().max(2048), html: z.string().min(1) });
const request = z.discriminatedUnion('action', [
  z.object({ action: z.literal('read') }),
  document.extend({ action: z.literal('create'), access, hours: z.union([z.literal(1), z.literal(24), z.literal(168)]) }),
  document.extend({ action: z.literal('update'), id }),
  z.object({ action: z.literal('revoke'), id }),
]);
const scope = z.object({ scope: z.string().min(1).max(16384) });
type PublicationRequest = { scope: string; input: z.infer<typeof request> };
type Publication = z.infer<typeof publication>;
const view = ({ id, title, access, expiresAt, url, key, pin }: Publication, locked = false) =>
  ({ id, title, access, expiresAt, url: `${url}#${key}`, pin, locked });

const checkBase = (base: string) => {
  if (!isSharingAvailable() || !isRelayBaseAllowed(base)) {
    throw new OpenChamberControlError('Sharing unavailable', 403, { code: 'enterprise_mode' });
  }
};

export function parsePublicationRequest(body: Request['body']): PublicationRequest {
  const target = scope.safeParse(body);
  const parsed = request.safeParse(body);
  if (!target.success || !parsed.success) throw new OpenChamberControlError('Invalid publication request', 400);
  return { scope: target.data.scope, input: parsed.data };
}

type Options = ShareStoreOptions & {
  relay: Pick<ReturnType<typeof createShareRelayClient>, 'publish' | 'update' | 'close' | 'states'>;
  resolveRelayBase: () => Promise<string>;
};

export function createWalkthroughPublications(options: Options) {
  const { relay, resolveRelayBase, now = Date.now } = options;
  const store = createJsonFile(options, 'walkthroughs.json', z.record(z.string(), publication), () => ({}));
  const busy = new Set<string>();
  const conflict = () => new OpenChamberControlError('Publication changed', 409);
  return async ({ scope: target, input }: PublicationRequest) => {
    const key = createHash('sha256').update(target).digest('hex');
    if (busy.has(key)) throw conflict();
    busy.add(key);
    try {
      const existing = await store.update(records => {
        for (const [k, entry] of Object.entries(records)) if (entry.expiresAt <= now()) delete records[k];
        return records[key];
      });
      const base = existing?.base ?? await resolveRelayBase();
      checkBase(base);
      if (input.action === 'read') {
        if (!existing) return null;
        const [state] = await relay.states(base, [existing.id]);
        if (!state || state.id !== existing.id || state.status === 'unavailable') throw new OpenChamberControlError('Status unavailable', 502);
        if (state.status === 'open' || state.status === 'locked') return view(existing, state.status === 'locked');
        await store.update(records => { delete records[key]; });
        return null;
      }
      if (input.action === 'create' ? Boolean(existing) : existing?.id !== input.id) throw conflict();
      if (input.action === 'revoke') {
        const closed = await relay.close(base, input.id);
        if (closed?.id !== input.id || !closed.closed) throw new OpenChamberControlError('Could not revoke publication', 502);
        await store.update(records => { delete records[key]; });
        return null;
      }
      const link = existing ? fromBase64Url(existing.key) : generateLinkKey();
      const pin = existing ? existing.pin : input.action === 'create' && input.access === 'pin' ? generatePin() : null;
      const { encKey, authHash } = await deriveShareKeys(link, pin ?? 'openchamber-public-walkthrough-v1');
      const blob = await sealJson(encKey, { v: 1, title: input.title, html: input.html }, DOCUMENT_AAD);
      if (blob.length > 32 * 1024 * 1024) throw new OpenChamberControlError('Document too large', 413);
      checkBase(base);
      if (input.action === 'update') {
        if (!existing) throw conflict();
        const result = await relay.update(base, input.id, blob);
        if (!z.object({ id: z.literal(input.id) }).safeParse(result).success) throw conflict();
        const updated = { ...existing, title: input.title };
        await store.update(records => { records[key] = updated; });
        return view(updated);
      }
      const expiresAt = now() + input.hours * 3600000;
      const created = z.object({ id, url: z.string().url() }).parse(await relay.publish(base, blob, { access: input.access, expiresAt, authHash }));
      try {
        const url = new URL(created.url);
        if (url.pathname !== `/w/${created.id}` || url.search || url.hash || url.username || url.password ||
          (url.protocol !== 'https:' && url.origin !== new URL(base).origin)) throw new OpenChamberControlError('Invalid publication URL', 502);
        const entry = { ...created, title: input.title, access: input.access, expiresAt, base, key: toBase64Url(link), pin };
        await store.update(records => { records[key] = entry; });
        return view(entry);
      } catch (error) {
        if (isRelayBaseAllowed(base)) await relay.close(base, created.id).catch(() => null);
        throw error;
      }
    } finally {
      busy.delete(key);
    }
  };
}
