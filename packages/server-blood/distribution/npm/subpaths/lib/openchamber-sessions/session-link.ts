import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/openchamber-sessions/session-link.js';
export type * from '../../../contracts/lib/openchamber-sessions/session-link.js';
import { z } from 'zod';
import { sourceControlProviderDescriptors } from '../source-control/provider-descriptors.js';
import { buildLinkedIssuesPatch, withoutExtensionLinkOwner } from './session-linked-issues.js';
import type { TrackerImplementation } from '../trackers/tracker-contract.js';
import type { JsonValue } from '@opencode/client';
import type { SessionMetadata } from './session-metadata-store.js';
type MatchTrackerUrl = (url: string) => { provider: string; identifier: string; instance?: string | null } | null;
interface LinkRequest {
  sessionId: string | null | undefined;
  directory?: string | null | undefined;
  link: unknown;
}
interface UnlinkRequest {
  sessionId: string | null | undefined;
  directory?: string | null | undefined;
  target: { url?: JsonValue | undefined; identifier?: JsonValue | undefined } | null | undefined;
}
const MAX_TITLE_LENGTH = 300;
const MAX_IDENTIFIER_LENGTH = 64;

const linkInputSchema = z.object({
  url: z.string().trim().min(1),
  title: z.string().trim().min(1).transform((title) => title.slice(0, MAX_TITLE_LENGTH)),
  kind: z.enum(['change', 'issue']),
  identifier: z.string().trim().max(MAX_IDENTIFIER_LENGTH).optional(),
});
const threadPathOf = (host: string, pathname: string) => {
  for (const descriptor of sourceControlProviderDescriptors.list()) {
    const { hosts, pattern } = descriptor.urls.thread;
    if (hosts !== 'any' && !hosts.includes(host)) continue;
    const match = pattern.exec(pathname);
    if (match) return { provider: descriptor.id, match };
  }
  return null;
};

const entryFor = binding<(link: z.output<typeof linkInputSchema>, stamp: number, thread: typeof threadPathOf, tracker?: MatchTrackerUrl) => ReturnType<typeof API.buildLinkEntry>>('sessionRuntime.link');
export const buildLinkEntry: typeof API.buildLinkEntry = (input, stamp, { matchTrackerUrl } = {}) => {
  const parsed = linkInputSchema.safeParse(input);
  return parsed.success ? entryFor(parsed.data, stamp, threadPathOf, matchTrackerUrl)
    : { error: 'Pass the link as parameters.link: { url, title, kind: "change" | "issue", identifier? }; the link was not added' };
};
const patch = binding<(metadata: Parameters<typeof API.buildLinkPatch>[0], entry: API.LinkEntry, detach: typeof withoutExtensionLinkOwner) => ReturnType<typeof API.buildLinkPatch>>('sessionRuntime.patch');
export const buildLinkPatch: typeof API.buildLinkPatch = (metadata, entry) => patch(metadata, entry, withoutExtensionLinkOwner);
const linkMetadataSchema = z.looseObject({
  openchamber: z.looseObject({ linked_issues: z.array(z.unknown()).catch([]) }).catch({ linked_issues: [] }),
}).catch({ openchamber: { linked_issues: [] } });

const trackerUrlMatcher = async (trackers: NonNullable<Parameters<typeof API.createSessionLinker>[0]['trackers']> | null) => {
  const matchers: { provider: string; matchUrl: TrackerImplementation['matchUrl'] }[] = [];
  for (const provider of trackers?.list() ?? []) {
    try {
      const tracker = await trackers?.implementation(provider);
      if (tracker?.matchUrl instanceof Function) matchers.push({ provider, matchUrl: tracker.matchUrl });
    } catch { continue; }
  }
  return (url: string) => {
    for (const { provider, matchUrl } of matchers) {
      const match = matchUrl(url);
      if (match) return { provider, identifier: match.identifier, instance: match.instance ?? null };
    }
    return null;
  };
};

const storedLinkSchema = z.looseObject({
  id: z.string(),
  url: z.string().optional().catch(undefined),
  identifier: z.string().optional().catch(undefined),
  instance: z.string().optional().catch(undefined),
  number: z.number().optional().catch(undefined),
  kind: z.string().optional().catch(undefined),
  title: z.string().optional().catch(undefined),
});

type StoredLink = z.infer<typeof storedLinkSchema>;
const storedLinks = (metadata: SessionMetadata | JsonValue | undefined) => linkMetadataSchema.parse(metadata ?? {}).openchamber.linked_issues
  .flatMap((item) => {
    const parsed = storedLinkSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });

const matching = binding<(links: StoredLink[], url: string | null, identifier: string | null, id?: string) => StoredLink[]>('sessionRuntime.matches');
const trimmedText = (value: JsonValue | undefined) => z.string().trim().safeParse(value).data || null;

export const createSessionLinker: typeof API.createSessionLinker = ({ updateMetadata, createError, trackers = null, now = Date.now }) => {
  const link = async ({ sessionId, directory, link: input }: LinkRequest) => {
    if (!sessionId) throw createError('sessionId is required when the call does not come from a session', 400);
    const { entry, error } = buildLinkEntry(input, now(), { matchTrackerUrl: await trackerUrlMatcher(trackers) });
    if (error !== undefined) throw createError(error, 400);

    const { changed } = await updateMetadata(sessionId, (current) => buildLinkPatch(current, entry), { directory: directory ?? '' });
    return { sessionId, linked: entry, changed };
  };

  const unlink = async ({ sessionId, directory, target }: UnlinkRequest) => {
    if (!sessionId) throw createError('sessionId is required when the call does not come from a session', 400);
    const url = trimmedText(target?.url);
    const identifier = trimmedText(target?.identifier);
    if (!url && !identifier) throw createError('Name the link to remove by url or identifier, the way it was linked', 400);
    const matchTrackerUrl = url ? await trackerUrlMatcher(trackers) : undefined;

    let matches: StoredLink[] = [];
    let linkedUrls: string[] = [];
    const { changed } = await updateMetadata(sessionId, (current) => {
      const id = url ? buildLinkEntry({url, title: 'unlink', kind: 'issue'}, 0, { matchTrackerUrl }).entry?.id : undefined;
      matches = matching(storedLinks(current), url, identifier, id);
      if (matches.length === 0) {
        linkedUrls = storedLinks(current).map((entry) => entry.url ?? entry.id);
        return null;
      }
      if (!url && matches.length > 1) return null;
      return buildLinkedIssuesPatch(current, matches, false);
    }, { directory: directory ?? '' });

    if (matches.length === 0) {
      throw createError(`No link on this session matches ${url ?? identifier}. Linked: ${linkedUrls.join(', ') || 'nothing'}`, 404);
    }
    if (!url && matches.length > 1) {
      throw createError(`${identifier} names ${matches.length} links: ${matches.map((entry) => entry.url ?? entry.id).join(', ')}. Pass url to pick one; nothing was removed`, 409);
    }
    const unlinked = matches.map(({ id, number, title, url: address, kind }) => ({ id, number, title, url: address, kind }));
    return { sessionId, unlinked, changed };
  };

  return { link, unlink };
};
