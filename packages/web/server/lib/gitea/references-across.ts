import { createHash } from 'node:crypto';
import { z } from 'zod';
import { mapLimited } from '../shared/map-limited.js';
import type { SourceControlJson } from '@openchamber/sdk';
import type { JsonValue } from '../shared/json-values.js';
import type { ProviderReadContext } from '../source-control/provider-contract.js';

const PAGE_SIZE = 30;
const MAX_READS_PER_LIST = 4;
const ACROSS_CONCURRENCY = 4;
const DETAIL_CONCURRENCY = 4;
const BODY_PREVIEW_MAX = 20_000;
const CACHE_TTL_MS = 30_000;
const CACHE_MAX_ENTRIES = 400;
const MAX_CONTEXTS = 100;

export type CandidateKind = 'issue' | 'pull';
export type CandidateRepo = { owner: string; name: string; url: string; source: 'origin' | 'upstream' };
export type CandidateOptions = {
  kind: CandidateKind;
  state: string;
  people: string;
  query: string;
  page: number;
  remote: string;
};
export type CandidatePage = {
  repo: CandidateRepo;
  entries: Array<{ raw: JsonValue; keep: boolean }>;
  hasMore: boolean;
  order: 'created' | 'updated';
  needsDetail: boolean;
};
export interface CandidateService {
  listReferenceCandidates(directory: string, options: CandidateOptions): Promise<CandidatePage>;
  readPullDetail(repo: Pick<CandidateRepo, 'owner' | 'name'>, number: number): Promise<JsonValue>;
}

type FolderStatus = 'no-repo' | 'disconnected' | 'invalid-context' | 'error';
type Identity = { instance: string; accountId: string };

const contextSchema = z.strictObject({
  directory: z.string().trim().min(1),
  repositoryId: z.string().min(1),
  provider: z.string().min(1),
  instance: z.string().min(1),
  accountId: z.string().min(1),
  bindingRevision: z.number().int().nonnegative(),
  primaryRemote: z.string().min(1),
});

const requestSchema = z.strictObject({
  contexts: z.array(contextSchema),
  kind: z.enum(['issue', 'pull', 'discussion']),
  state: z.enum(['open', 'closed', 'merged', 'all', 'unanswered']).optional(),
  people: z.enum(['any', 'assigned', 'created', 'reviewRequested']).optional(),
  labels: z.array(z.string()).max(0).optional(),
  query: z.string().optional(),
  cursor: z.string().max(100_000).nullable().optional(),
});

export type AcrossInput = NonNullable<ReturnType<typeof readReferencesAcrossRequest>>;
type AcrossContext = AcrossInput['contexts'][number];

export function readReferencesAcrossRequest(body: SourceControlJson, providerId: string) {
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return null;
  if (parsed.data.contexts.some((context) => context.provider !== providerId)) return null;
  const folders = new Map<string, z.infer<typeof contextSchema>>();
  for (const context of parsed.data.contexts) {
    if (!folders.has(context.directory)) folders.set(context.directory, context);
  }
  if (folders.size > MAX_CONTEXTS) return null;
  return {
    ...parsed.data,
    contexts: [...folders.values()],
    directories: parsed.data.contexts.map((context) => context.directory),
  };
}

const invalidCursor = () => Object.assign(new Error('Invalid references cursor'), {
  status: 400, code: 'INVALID_REFERENCES_CURSOR',
});

const statusSchema = z.enum(['no-repo', 'disconnected', 'invalid-context', 'error']);
const anchorSchema = z.strictObject({
  page: z.number().int().min(1),
  number: z.number().int(),
  order: z.number(),
});
const positionSchema = z.strictObject({
  page: z.number().int().min(1),
  index: z.number().int().min(0),
  done: z.boolean(),
  repo: z.strictObject({ owner: z.string(), repo: z.string(), url: z.string() }).nullable(),
  status: statusSchema.nullable(),
  last: anchorSchema.nullable(),
});
type Anchor = z.infer<typeof anchorSchema>;
const cursorSchema = z.strictObject({
  version: z.literal(1),
  scope: z.string().regex(/^[a-f0-9]{64}$/),
  lists: z.array(positionSchema).max(MAX_CONTEXTS),
});
type Position = z.infer<typeof positionSchema>;

const readCursor = (cursor: string, scope: string, count: number): Position[] => {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(cursor)) throw invalidCursor();
    const decoded = Buffer.from(cursor, 'base64url');
    if (decoded.toString('base64url') !== cursor) throw invalidCursor();
    const parsed = cursorSchema.parse(JSON.parse(decoded.toString('utf8')));
    if (parsed.scope !== scope || parsed.lists.length !== count) throw invalidCursor();
    return parsed.lists;
  } catch {
    throw invalidCursor();
  }
};

const optionalText = z.string().nullish().transform((value) => (value?.trim() ? value : null));
const labelSchema = z.object({ name: z.string().trim().min(1), color: optionalText });
const headRepoSchema = z.object({
  name: z.string().trim().min(1),
  owner: z.object({ login: z.string().trim().min(1) }),
  html_url: z.string().trim().min(1),
  clone_url: optionalText,
  ssh_url: optionalText,
});
const rawItemSchema = z.object({
  number: z.number().int(),
  title: z.string().trim().min(1),
  html_url: z.string().trim().min(1),
  state: z.string(),
  body: z.string().nullish(),
  created_at: optionalText,
  updated_at: optionalText,
  user: z.object({ login: optionalText, avatar_url: optionalText }).nullish().catch(null),
  labels: z.array(z.unknown()).nullish(),
  comments: z.number().int().nullish().catch(null),
  pull_request: z.unknown().optional(),
  merged: z.boolean().nullish().catch(null),
  draft: z.boolean().nullish().catch(null),
  head: z.object({
    ref: optionalText,
    sha: optionalText,
    repo: headRepoSchema.nullish().catch(null),
  }).nullish().catch(null),
  base: z.object({ ref: optionalText }).nullish().catch(null),
});
type RawItem = z.infer<typeof rawItemSchema>;
type Author = { login: string; avatarUrl?: string };
type Label = { name: string; color?: string };
type HeadRepo = { owner: string; repo: string; url: string; cloneUrl?: string; sshUrl?: string };

const readItem = (raw: JsonValue) => {
  const parsed = rawItemSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
};

const previewBody = (body: RawItem['body']) => {
  const value = body ?? '';
  return value.length > BODY_PREVIEW_MAX
    ? { body: value.slice(0, BODY_PREVIEW_MAX), bodyTruncated: true }
    : { body: value, bodyTruncated: false };
};

const authorOf = (item: RawItem) => {
  const login = item.user?.login;
  if (!login) return null;
  const author: Author = { login };
  if (item.user?.avatar_url) author.avatarUrl = item.user.avatar_url;
  return author;
};

const labelsOf = (item: RawItem) => (item.labels ?? []).flatMap((entry) => {
  const parsed = labelSchema.safeParse(entry);
  if (!parsed.success) return [];
  const label: Label = { name: parsed.data.name };
  if (parsed.data.color) label.color = parsed.data.color.replace(/^#/, '');
  return [label];
});

const sourceRepoOf = (repo: CandidateRepo) => ({ owner: repo.owner, repo: repo.name, source: repo.source });

const commonOf = (item: RawItem, repo: CandidateRepo) => ({
  number: item.number,
  title: item.title,
  url: item.html_url,
  ...previewBody(item.body),
  createdAt: item.created_at,
  updatedAt: item.updated_at,
  author: authorOf(item),
  labels: labelsOf(item),
  commentCount: item.comments ?? 0,
  sourceRepo: sourceRepoOf(repo),
});

export function issueReference(raw: JsonValue, repo: CandidateRepo, directory: string) {
  const item = readItem(raw);
  if (!item || item.pull_request != null) return null;
  if (item.state !== 'open' && item.state !== 'closed') return null;
  return {
    kind: 'issue' as const,
    ...commonOf(item, repo),
    state: item.state === 'open' ? 'open' as const : 'completed' as const,
    directory,
  };
}

const headRepoOf = (head: NonNullable<RawItem['head']>) => {
  if (!head.repo) return null;
  const mapped: HeadRepo = {
    owner: head.repo.owner.login, repo: head.repo.name, url: head.repo.html_url,
  };
  if (head.repo.clone_url) mapped.cloneUrl = head.repo.clone_url;
  if (head.repo.ssh_url) mapped.sshUrl = head.repo.ssh_url;
  return mapped;
};

export function pullReference(raw: JsonValue, repo: CandidateRepo, directory: string) {
  const item = readItem(raw);
  const head = item?.head;
  if (!item || !head?.ref || !head.sha || !item.base?.ref) return null;
  const state = item.merged === true ? 'merged' : item.state;
  if (state !== 'open' && state !== 'closed' && state !== 'merged') return null;
  return {
    kind: 'pull' as const,
    ...commonOf(item, repo),
    state,
    draft: item.draft === true || /^\s*(?:wip:|\[wip\])\s*/i.test(item.title),
    head: head.ref,
    base: item.base.ref,
    headSha: head.sha,
    headRepo: headRepoOf(head),
    directory,
  };
}

const failureSchema = z.object({
  status: z.number().int().optional().catch(undefined),
  response: z.object({ status: z.number().int().optional().catch(undefined) }).optional().catch(undefined),
  code: z.string().optional().catch(undefined),
  name: z.string().optional().catch(undefined),
  sourceControlAccountUnavailable: z.unknown().optional(),
  sourceControlIdentity: z.object({ instance: z.string(), accountId: z.string() }).optional().catch(undefined),
  sourceControlPersistedAccount: z.boolean().optional().catch(undefined),
});

export const readFailure = (cause: unknown) => {
  const parsed = failureSchema.safeParse(cause);
  const failure = parsed.success ? parsed.data : {};
  return { ...failure, upstreamStatus: failure.status ?? failure.response?.status ?? null, code: failure.code ?? '' };
};

const failureStatus = (failure: ReturnType<typeof readFailure>): FolderStatus => {
  if (failure.sourceControlAccountUnavailable || failure.upstreamStatus === 401) return 'disconnected';
  const { code } = failure;
  if (code === 'GITEA_NO_REPOSITORY') return 'no-repo';
  if (code.startsWith('SOURCE_CONTROL_BINDING_') || code.startsWith('SOURCE_CONTROL_LOCK_')
    || code === 'INVALID_SOURCE_CONTROL_READ_CONTEXT' || code === 'INVALID_SOURCE_CONTROL_BINDING') {
    return 'invalid-context';
  }
  return 'error';
};

const pageCache = new Map<string, { at: number; value: CandidatePage }>();

export const resetReferencePageCache = () => pageCache.clear();

const cachedPage = async (key: string, read: () => Promise<CandidatePage>) => {
  const now = Date.now();
  const held = pageCache.get(key);
  if (held && now - held.at < CACHE_TTL_MS) return held.value;
  const value = await read();
  pageCache.delete(key);
  pageCache.set(key, { at: now, value });
  while (pageCache.size > CACHE_MAX_ENTRIES) {
    const oldest = pageCache.keys().next();
    if (oldest.done) break;
    pageCache.delete(oldest.value);
  }
  return value;
};

type Entry = { raw: JsonValue; item: RawItem | null; keep: boolean };
type Loaded = { page: CandidatePage; entries: Entry[] };

type List = {
  index: number;
  directory: string;
  trusted: ProviderReadContext | null;
  service: CandidateService | null;
  page: number;
  at: number;
  loaded: Loaded | null;
  reads: number;
  done: boolean;
  repo: Position['repo'];
  status: FolderStatus | null;
  last: Anchor | null;
  resumeAfter: Anchor | null;
};

type Fill = 'head' | 'done' | 'blocked' | 'failed';

const orderValue = (item: RawItem, order: CandidatePage['order']) => Date.parse((order === 'updated' ? item.updated_at : item.created_at) ?? '') || 0;

const resumeIndex = (loaded: Loaded, anchor: Anchor) => {
  const order = loaded.page.order;
  const same = loaded.entries.findIndex((entry) => entry.keep && entry.item?.number === anchor.number
    && orderValue(entry.item, order) === anchor.order);
  if (same >= 0) return same + 1;
  const next = loaded.entries.findIndex((entry) => {
    if (!entry.keep || !entry.item) return false;
    const value = orderValue(entry.item, order);
    return value < anchor.order || (value === anchor.order && entry.item.number < anchor.number);
  });
  return next < 0 ? loaded.entries.length : next;
};

export async function readReferencesAcross({
  input, providerId, validateReadContext, resolveService, onFolderFailure,
}: {
  input: AcrossInput;
  providerId: string;
  validateReadContext: (context: AcrossContext) => Promise<ProviderReadContext | null>;
  resolveService: (trusted: ProviderReadContext) => Promise<CandidateService>;
  onFolderFailure?: (cause: unknown, identity: Identity) => Promise<void>;
}) {
  const kind = input.kind;
  const state = input.state ?? 'open';
  const people = input.people ?? 'any';
  const query = input.query?.trim() ?? '';

  if (kind === 'discussion') {
    if (input.cursor) throw invalidCursor();
    return {
      items: [],
      cursor: null,
      hasMore: false,
      total: 0,
      repositories: input.directories.map((directory) => ({ directory, status: 'no-repo' as const })),
    };
  }

  const scope = createHash('sha256').update(JSON.stringify({
    providerId, kind, state, people, query,
    contexts: input.contexts.map((context) => [
      context.directory, context.repositoryId, context.instance, context.accountId, context.bindingRevision, context.primaryRemote,
    ]),
  })).digest('hex');
  const positions: Position[] = input.cursor
    ? readCursor(input.cursor, scope, input.contexts.length)
    : input.contexts.map(() => ({ page: 1, index: 0, done: false, repo: null, status: null, last: null }));

  const lists: List[] = input.contexts.map((context, index) => {
    const position = positions[index] ?? { page: 1, index: 0, done: true, repo: null, status: 'error' as const, last: null };
    const last = position.last;
    return {
      index,
      directory: context.directory,
      trusted: null,
      service: null,
      page: last ? Math.max(last.page, position.page - 1) : position.page,
      at: last ? 0 : position.index,
      loaded: null,
      reads: 0,
      done: position.done,
      repo: position.repo,
      status: position.status,
      last,
      resumeAfter: last,
    };
  });

  const fail = async (list: List, cause: unknown, identity: Identity) => {
    if (list.status !== null) return;
    const failure = readFailure(cause);
    const status = failureStatus(failure);
    list.status = status;
    list.done = true;
    if (status === 'error') {
      console.error(`Failed to search ${providerId} references across repositories:`, {
        status: failure.upstreamStatus, code: failure.code || null, name: failure.name ?? null,
      });
    }
    if (onFolderFailure) await onFolderFailure(cause, identity);
  };

  const services = new Map<string, Promise<CandidateService>>();
  await mapLimited(lists.filter((list) => !list.done), ACROSS_CONCURRENCY, async (list) => {
    const context = list ? input.contexts[list.index] : undefined;
    if (!list || !context) return;
    try {
      const trusted = await validateReadContext({ ...context, provider: providerId });
      if (!trusted) {
        list.status = 'invalid-context';
        list.done = true;
        return;
      }
      list.trusted = trusted;
      const accountKey = JSON.stringify([trusted.instance, trusted.accountId]);
      let service = services.get(accountKey);
      if (!service) {
        service = resolveService(trusted);
        services.set(accountKey, service);
      }
      list.service = await service;
    } catch (error) {
      await fail(list, error, list.trusted ?? context);
    }
  });

  const pageKey = (list: List, trusted: ProviderReadContext) => JSON.stringify([
    providerId, trusted.instance, trusted.accountId, list.directory, trusted.repositoryId, trusted.bindingRevision,
    trusted.primaryRemote, kind, state, people, query, list.page,
  ]);

  const settle = (list: List): Fill | null => {
    const loaded = list.loaded;
    if (!loaded) return null;
    while (list.at < loaded.entries.length && !loaded.entries[list.at]?.keep) list.at += 1;
    if (list.at < loaded.entries.length) return 'head';
    if (!loaded.page.hasMore || loaded.entries.length === 0) {
      list.done = true;
      return 'done';
    }
    list.page += 1;
    list.at = 0;
    list.loaded = null;
    return null;
  };

  const fill = async (list: List): Promise<Fill> => {
    const { trusted, service } = list;
    if (!trusted || !service) return 'failed';
    for (;;) {
      const settled = settle(list);
      if (settled) return settled;
      if (list.reads >= MAX_READS_PER_LIST) return 'blocked';
      list.reads += 1;
      let page: CandidatePage;
      try {
        page = await cachedPage(pageKey(list, trusted), () => service.listReferenceCandidates(list.directory, {
          kind, state, people, query, page: list.page, remote: trusted.primaryRemote,
        }));
      } catch (error) {
        await fail(list, error, trusted);
        return 'failed';
      }
      list.loaded = {
        page,
        entries: page.entries.map((entry) => {
          const item = readItem(entry.raw);
          return { raw: entry.raw, item, keep: entry.keep && item !== null };
        }),
      };
      if (list.resumeAfter) {
        list.at = resumeIndex(list.loaded, list.resumeAfter);
        list.resumeAfter = null;
      }
      list.repo ??= { owner: page.repo.owner, repo: page.repo.name, url: page.repo.url };
    }
  };

  const headOf = (list: List) => list.loaded?.entries[list.at] ?? null;
  const live = (list: List) => !list.done && list.trusted !== null && list.service !== null;

  const before = (left: List, right: List) => {
    const a = headOf(left)?.item;
    const b = headOf(right)?.item;
    if (!a || !b) return Boolean(a);
    const order = left.loaded?.page.order ?? 'updated';
    const byOrder = orderValue(a, order) - orderValue(b, order);
    if (byOrder !== 0) return byOrder > 0;
    if (a.number !== b.number) return a.number > b.number;
    return left.directory < right.directory;
  };

  const picked: Array<{ list: List; raw: JsonValue; page: CandidatePage; number: number }> = [];
  while (picked.length < PAGE_SIZE) {
    const waiting = lists.filter((list) => live(list) && headOf(list) === null);
    const fills = await mapLimited(waiting, ACROSS_CONCURRENCY, (list) => (list ? fill(list) : 'failed'));
    if (fills.includes('blocked')) break;
    let best: List | null = null;
    for (const list of lists) {
      if (!live(list) || headOf(list) === null) continue;
      if (!best || before(list, best)) best = list;
    }
    const head = best ? headOf(best) : null;
    if (!best?.loaded || !head?.item) break;
    picked.push({ list: best, raw: head.raw, page: best.loaded.page, number: head.item.number });
    best.last = { page: best.page, number: head.item.number, order: orderValue(head.item, best.loaded.page.order) };
    best.at += 1;
    settle(best);
  }
  for (const list of lists) {
    if (live(list) && headOf(list) === null) settle(list);
  }

  const items = (await mapLimited(picked, DETAIL_CONCURRENCY, async (entry) => {
    if (!entry) return null;
    const { list, page } = entry;
    let raw = entry.raw;
    if (kind === 'pull' && page.needsDetail) {
      if (!list.service || !list.trusted) return null;
      try {
        raw = await list.service.readPullDetail(page.repo, entry.number);
      } catch (error) {
        if (readFailure(error).upstreamStatus === 404) return null;
        await fail(list, error, list.trusted);
        return null;
      }
    }
    return kind === 'pull' ? pullReference(raw, page.repo, list.directory) : issueReference(raw, page.repo, list.directory);
  })).filter((item) => item !== null);

  const hasMore = lists.some((list) => !list.done);
  const repositories = input.directories.map((directory) => {
    const list = lists.find((entry) => entry.directory === directory);
    if (!list) return { directory, status: 'error' as const };
    if (list.status) return { directory, status: list.status };
    if (!list.repo) return { directory, status: 'no-repo' as const };
    return { directory, status: 'included' as const, repo: list.repo };
  });
  const nextPositions: Position[] = lists.map((list) => ({
    page: list.page, index: list.at, done: list.done, repo: list.repo, status: list.status, last: list.last,
  }));

  return {
    items,
    cursor: hasMore ? Buffer.from(JSON.stringify({ version: 1, scope, lists: nextPositions })).toString('base64url') : null,
    hasMore,
    total: items.length,
    repositories,
  };
}
