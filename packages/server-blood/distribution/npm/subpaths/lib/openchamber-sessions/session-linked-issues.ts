import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { GUEST_ATTACH_URL_MAX, isAppUrlScheme } from '@openchamber/sdk';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/openchamber-sessions/session-linked-issues.js';
export type * from '../../../contracts/lib/openchamber-sessions/session-linked-issues.js';

const text = z.string();
const required = text.min(1);
const entry = z.looseObject({
  id: required, title: required, url: required, kind: z.enum(['issue', 'pull', 'tracker', 'linear', 'guest', 'external']),
});
const owner = z.object({ sessionId: text, storageId: text });
const stored = z.looseObject({ id: text, url: text, kind: text, number: z.number().optional() });
const owned = stored.extend({ extensionLinkOwner: owner });
const fields = z.looseObject({ linked_issues: z.array(z.unknown()) });
const document = z.looseObject({ openchamber: fields });
const extension = z.object({ id: required, storageId: required, frameDirectory: text.trim().min(1).optional() });
function address(value: string) {
  if (!URL.canParse(value)) return null;
  const parsed = new URL(value);
  const scheme = parsed.protocol.slice(0, -1);
  return scheme === 'http' || scheme === 'https' || isAppUrlScheme(scheme) ? parsed.href : null;
}
const url = text.trim().max(GUEST_ATTACH_URL_MAX).refine(value => address(value) !== null, 'expected an http(s) or app link');
const guest = entry.extend({ kind: z.literal('guest'), identifier: required, url, providerId: required.optional() });
const operation = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('link'), extension, entry: guest }),
  z.object({ operation: z.literal('unlink'), extension, url }),
]);
const edit = z.object({ entries: z.array(entry), linked: z.boolean() });
export const parseExtensionLinkOperation: typeof API.parseExtensionLinkOperation = input => operation.safeParse(input);
export const withoutExtensionLinkOwner: typeof API.withoutExtensionLinkOwner = ({ extensionLinkOwner: _owner, ...item }) => item;
export const parseLinkOperation: typeof API.parseLinkOperation = input => {
  const parsed = edit.safeParse(input ?? {});
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const at = first?.path.length ? ` at ${first.path.join('.')}` : '';
    return { ok: false, error: `invalid link operation${at}: ${first?.message ?? 'expected entries and linked'}` };
  }
  return { ok: true, entries: parsed.data.entries.map(({ extensionLinkOwner: _owner, ...item }) => item), linked: parsed.data.linked };
};
const codec = {
  entry: stored, owned, owner, equal: isDeepStrictEqual, address,
  thread: (value: string) => value.trim().replace(/\/+$/, '').toLowerCase(),
  provider(extension: string, requested?: string) {
    const match = requested?.match(/^node:[0-9a-f]{12}:([\s\S]*)$/);
    return match && match[1] === extension ? requested : extension;
  },
};
type Entries = API.LinkedIssuesPatch['openchamber']['linked_issues'];
type Args = Parameters<typeof API.buildExtensionLinksPatch>;
const preserve = binding<(stored: Entries, incoming: Entries, remove: typeof withoutExtensionLinkOwner,
  validators: typeof codec) => Entries>('core.linkOwners');
const patch = binding<(stored: Entries, incoming: readonly API.LinkedEntryIdentity[], linked: boolean,
  validators: typeof codec) => API.LinkedIssuesPatch | null>('core.linkPatch');
const apply = binding<(stored: Entries, request: Args[1], owner: Args[2], validators: typeof codec) =>
  API.LinkedIssuesPatch | null>('core.extensionLinks');
const list = (value: Parameters<typeof API.buildLinkedIssuesPatch>[0]) =>
  document.safeParse(value).data?.openchamber.linked_issues ?? [];
export const preserveUnchangedLinkOwners: typeof API.preserveUnchangedLinkOwners = (current, patch) => {
  const parsed = fields.safeParse(patch.openchamber).data;
  if (!parsed) return patch;
  const linked_issues = preserve(list(current), parsed.linked_issues, withoutExtensionLinkOwner, codec);
  return { ...patch, openchamber: { ...parsed, linked_issues } };
};
export const buildLinkedIssuesPatch: typeof API.buildLinkedIssuesPatch = (current, entries, linked) =>
  patch(list(current), entries, linked, codec);
export const buildExtensionLinksPatch: typeof API.buildExtensionLinksPatch = (current, request, owner) =>
  apply(list(current), request, owner, codec);
