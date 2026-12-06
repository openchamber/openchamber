import {
  ContactError,
  PageEndpointError,
  PageMalformedError,
  answerReceivedPage,
  fetchAccountHeads,
  fetchPageInbox,
  fetchPageShare,
  fromBase64Url,
  openPageDocument,
  openReceivedPage,
  pageContextDigest,
  PageRefusedError,
  safetyCode,
  toBase64Url,
  verifyContact,
  type AccountCredential,
  type ContactPin,
  type PageEndpoint,
  type PageIdentity,
  type PageInboxEntry,
  type VerifiedContact,
} from '@openchamber/account-core';
import { z } from 'zod';

import type { JsonValue } from '@/lib/opencode/model';
import type { ReceivedPage, ReceivedPageItem } from '@/lib/received-pages/api';
import { MAX_ANSWER_DATA_LENGTH, MAX_ANSWER_SUMMARY_LENGTH } from '@/lib/received-pages/answerLimits';
import { parsePhonePageId, phonePageId } from '@/lib/received-pages/phoneIds';
import { SharePageRequestError } from '@/lib/share-pages/api';

import { isPhoneAccountLeaving, phoneAccountGeneration, phoneAccountGenerations } from './phonePageGenerations';

const MAX_PAGES = 100;
const MAX_SEEN = 2_000;
const SEEN_KEPT_AFTER_DEADLINE_MS = 8 * 24 * 60 * 60_000;
const MAX_SOURCE_LENGTH = 200_000;
const MAX_SUMMARY_LENGTH = 500;

export type PhoneSecretStore = {
  read(alias: string): Promise<string | null>;
  write(alias: string, data: string): Promise<void>;
  remove(alias: string): Promise<void>;
};

export type PhoneDocumentStore = {
  get(key: string): Promise<Uint8Array | null>;
  put(key: string, bytes: Uint8Array): Promise<void>;
  remove(key: string): Promise<void>;
};

export type PhonePagesDeps = {
  gate: { approve(): Promise<(() => boolean) | null> };
  credentials(): Promise<AccountCredential[]>;
  identity(accountId: string): Promise<PageIdentity | null>;
  relayOf(apiUrl: string): string | null;
  fetch: typeof fetch;
  secrets: PhoneSecretStore;
  documents: PhoneDocumentStore;
  now?: () => number;
};

const headPinSchema = z.object({ seq: z.number().int().min(1), digest: z.string() });
const contactPinSchema = z.object({ accountId: z.string(), root: z.string(), incarnation: z.string(), head: headPinSchema });
const statusSchema = z.enum(['open', 'answered', 'expired', 'cancelled', 'missing']);
const planStepSchema = z.object({ id: z.string(), title: z.string(), detail: z.string().nullable() });
const sourceSchema = z.object({ format: z.enum(['ui', 'html', 'message', 'plan']), text: z.string(), summary: z.string().nullable(), steps: z.array(planStepSchema).optional() });

const pageSchema = z.object({
  shareId: z.string(),
  receivedAt: z.number(),
  kind: z.string(),
  wantsAnswer: z.boolean(),
  expiresAt: z.number(),
  status: statusSchema,
  title: z.string().nullable(),
  senderLabel: z.string(),
  sender: contactPinSchema,
  contact: z.enum(['confirmed', 'unconfirmed', 'keys-changed']),
  previousRoot: z.string().nullable(),
  pageKey: z.string(),
  context: z.string(),
  manifest: z.string(),
  answer: z.object({ summary: z.string(), data: z.json(), submittedAt: z.number() }).nullable(),
});

const indexSchema = z.object({
  v: z.literal(1),
  pages: z.record(z.string(), pageSchema),
  pins: z.record(z.string(), contactPinSchema),
  seen: z.record(z.string(), z.object({ until: z.number(), outcome: z.enum(['imported', 'refused', 'gone']) })),
});

type PhonePage = z.infer<typeof pageSchema>;
type PhonePageIndex = z.infer<typeof indexSchema>;
type OwnAccount = { accountId: string; deviceId: string };

const documentSchema = z.object({
  title: z.string().catch(''),
  html: z.string(),
  source: z.object({
    format: z.enum(['ui', 'html', 'message', 'plan']),
    text: z.string(),
    summary: z.string().nullish().transform((value) => value || null),
    steps: z.array(planStepSchema).max(60).optional(),
  }).nullish().catch(null),
});

type OpenedDocument = { title: string | null; html: string; source: z.infer<typeof sourceSchema> | null };

const readDocument = (value: JsonValue): OpenedDocument => {
  const { title, html, source } = documentSchema.parse(value);
  if (!source) return { title: title.trim() || null, html, source: null };
  const kept: z.infer<typeof sourceSchema> = { format: source.format, text: source.text.slice(0, MAX_SOURCE_LENGTH), summary: source.summary ? source.summary.slice(0, MAX_SUMMARY_LENGTH) : null };
  if (source.steps) kept.steps = source.steps;
  return { title: title.trim() || null, html, source: kept };
};

const emptyIndex = (): PhonePageIndex => ({ v: 1, pages: {}, pins: {}, seen: {} });
const indexAlias = ({ accountId, deviceId }: OwnAccount) => `pages.${accountId}.${deviceId}`;
const documentKey = (accountId: string, shareId: string) => `${accountId}/${shareId}`;

const notFound = () => new SharePageRequestError('No such shared page', 404, null);
const refused = (message: string, code: string | null) => new SharePageRequestError(message, 409, code);

const pinOf = (contact: VerifiedContact): ContactPin => ({ accountId: contact.accountId, root: contact.root, incarnation: contact.incarnation, head: contact.head });


class StaleRequestError extends Error {
  constructor() {
    super('The account or the server changed while pages were loading');
    this.name = 'StaleRequestError';
  }
}

const isDefinitive = (error: unknown) => error instanceof PageRefusedError
  || error instanceof PageMalformedError
  || error instanceof ContactError
  || error instanceof z.ZodError
  || (error instanceof PageEndpointError && error.status === 404);

type SenderCheck = { contact: VerifiedContact; state: PhonePage['contact']; previousRoot: string | null };

const senderOf = async (accountId: string, heads: Parameters<typeof verifyContact>[1], pin: ContactPin | null): Promise<SenderCheck> => {
  if (!pin) return { contact: await verifyContact(accountId, heads, null), state: 'unconfirmed', previousRoot: null };
  try {
    return { contact: await verifyContact(accountId, heads, pin), state: 'confirmed', previousRoot: null };
  } catch (error) {
    if (!(error instanceof ContactError) || error.problem !== 'root-changed') throw error;
    return { contact: await verifyContact(accountId, heads, null), state: 'keys-changed', previousRoot: pin.root };
  }
};

export const createPhonePages = ({ gate, credentials, identity, relayOf, fetch, secrets, documents, now = Date.now }: PhonePagesDeps) => {
  const listeners = new Set<() => void>();
  const opened = new Map<string, OpenedDocument>();
  const locks = new Map<string, Promise<unknown>>();
  let syncing: Promise<void> | null = null;
  let dirty = false;
  const forgotten = new Set<string>();

  const announce = () => {
    for (const listener of listeners) listener();
  };

  const readIndex = async (own: OwnAccount): Promise<PhonePageIndex> => {
    const raw = await secrets.read(indexAlias(own));
    if (raw === null) return emptyIndex();
    const parsed = indexSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : emptyIndex();
  };

  const serialized = <Result>(own: OwnAccount, task: () => Promise<Result>): Promise<Result> => {
    const alias = indexAlias(own);
    const run = (locks.get(alias) ?? Promise.resolve()).then(task);
    locks.set(alias, run.catch(() => undefined));
    return run;
  };

  const commit = <Result>(own: OwnAccount, alive: () => boolean, task: (index: PhonePageIndex) => Promise<Result>): Promise<Result> => serialized(own, async () => {
    const current = () => alive() && !forgotten.has(indexAlias(own));
    if (!current()) throw new StaleRequestError();
    const index = await readIndex(own);
    const result = await task(index);
    if (!current()) throw new StaleRequestError();
    await secrets.write(indexAlias(own), JSON.stringify(index));
    return result;
  });

  const session = async (credential: AccountCredential, startedAt: (accountId: string) => number) => {
    const approved = await gate.approve();
    const relayBase = relayOf(credential.apiUrl);
    if (!approved || !relayBase) return null;
    const generation = startedAt(credential.accountId);
    if (isPhoneAccountLeaving(credential.accountId)) return null;
    const alive = () => approved() && phoneAccountGeneration(credential.accountId) === generation && !isPhoneAccountLeaving(credential.accountId) && !forgotten.has(indexAlias(credential));
    const endpoint = (base: string): PageEndpoint => ({
      base,
      token: credential.token,
      fetch,
      beforeRequest: () => {
        if (!alive()) throw new StaleRequestError();
      },
    });
    return { alive, relay: endpoint(relayBase), api: endpoint(credential.apiUrl) };
  };

  const approvedCredentials = async () => ((await gate.approve()) ? (await credentials()).filter((credential) => !isPhoneAccountLeaving(credential.accountId)) : []);

  const markSeen = (index: PhonePageIndex, shareId: string, until: number, outcome: 'imported' | 'refused' | 'gone') => {
    index.seen[shareId] = { until, outcome };
    index.seen = Object.fromEntries(Object.entries(index.seen)
      .filter(([, entry]) => entry.until + SEEN_KEPT_AFTER_DEADLINE_MS > now())
      .sort(([, left], [, right]) => right.until - left.until)
      .slice(0, MAX_SEEN));
  };

  const prune = async (own: OwnAccount, index: PhonePageIndex) => {
    const dropped = Object.values(index.pages).sort((left, right) => right.receivedAt - left.receivedAt).slice(MAX_PAGES);
    for (const page of dropped) {
      delete index.pages[page.shareId];
      opened.delete(phonePageId(own.accountId, page.shareId));
      await documents.remove(documentKey(own.accountId, page.shareId));
    }
  };

  const importPage = async (live: NonNullable<Awaited<ReturnType<typeof session>>>, own: PageIdentity, entry: PageInboxEntry, pin: ContactPin | null) => {
    const share = await fetchPageShare(live.relay, entry.shareId);
    if ('gone' in share) return null;
    const sender = await senderOf(entry.fromAccountId, await fetchAccountHeads(live.api, entry.fromAccountId), pin);
    const result = await openReceivedPage({ share, shareId: entry.shareId, fromAccountId: entry.fromAccountId, identity: own, sender: sender.contact });
    const document = readDocument(result.document);
    const page: PhonePage = {
      shareId: entry.shareId,
      receivedAt: now(),
      kind: result.context.kind,
      wantsAnswer: result.context.wantsAnswer,
      expiresAt: result.context.deadline,
      status: 'open',
      title: document.title,
      senderLabel: result.context.from.name.trim() || entry.fromAccountId,
      sender: pinOf(sender.contact),
      contact: sender.state,
      previousRoot: sender.previousRoot,
      pageKey: toBase64Url(result.pageKey),
      context: toBase64Url(result.contextBytes),
      manifest: toBase64Url(result.manifest),
      answer: null,
    };
    return { blob: share.document, page, document };
  };

  const syncAccount = async (credential: AccountCredential, startedAt: (accountId: string) => number) => {
    const live = await session(credential, startedAt);
    const own = live ? await identity(credential.accountId) : null;
    if (!live || !own) return;
    const entries = await fetchPageInbox(live.relay);
    await commit(credential, live.alive, async (index) => {
      for (const entry of entries) {
        const known = index.pages[entry.shareId];
        if (known && !known.answer && known.status !== entry.status) {
          known.status = entry.status;
          dirty = true;
        }
        if (!known && !index.seen[entry.shareId] && entry.status !== 'open') markSeen(index, entry.shareId, entry.expiresAt, 'gone');
      }
    });
    try {
      for (const entry of entries) {
        const snapshot = await readIndex(credential);
        if (snapshot.pages[entry.shareId] || snapshot.seen[entry.shareId]) continue;
        let imported;
        try {
          imported = await importPage(live, own, entry, snapshot.pins[entry.fromAccountId] ?? null);
        } catch (error) {
          if (!isDefinitive(error)) throw error;
          await commit(credential, live.alive, async (index) => { markSeen(index, entry.shareId, entry.expiresAt, 'refused'); });
          continue;
        }
        const key = documentKey(credential.accountId, entry.shareId);
        await commit(credential, live.alive, async (index) => {
          if (index.pages[entry.shareId] || index.seen[entry.shareId]) return;
          if (!imported) {
            markSeen(index, entry.shareId, entry.expiresAt, 'gone');
            return;
          }
          const { page, blob, document } = imported;
          await documents.put(key, blob);
          if (!live.alive()) {
            await documents.remove(key);
            throw new StaleRequestError();
          }
          const pin = index.pins[page.sender.accountId];
          if (page.contact === 'confirmed' && pin && pin.root === page.sender.root && page.sender.head.seq > pin.head.seq) index.pins[page.sender.accountId] = page.sender;
          index.pages[entry.shareId] = page;
          markSeen(index, entry.shareId, page.expiresAt, 'imported');
          opened.set(phonePageId(credential.accountId, entry.shareId), document);
          dirty = true;
        });
      }
    } finally {
      if (live.alive()) await commit(credential, live.alive, (index) => prune(credential, index)).catch(() => undefined);
    }
  };

  const sync = (): Promise<void> => {
    const startedAt = phoneAccountGenerations();
    syncing ??= (async () => {
      dirty = false;
      for (const credential of await approvedCredentials()) await syncAccount(credential, startedAt).catch(() => undefined);
      if (dirty) announce();
    })().finally(() => { syncing = null; });
    return syncing;
  };

  const viewOf = async (accountId: string, page: PhonePage, relayHost: string) => ({
    receivedId: phonePageId(accountId, page.shareId),
    shareId: page.shareId,
    host: relayHost,
    status: page.status === 'open' && now() >= page.expiresAt ? 'expired' as const : page.status,
    kind: page.kind,
    wantsAnswer: page.wantsAnswer,
    expiresAt: page.expiresAt,
    attemptsLeft: null,
    opened: true,
    title: page.title,
    via: 'account' as const,
    sender: {
      label: page.senderLabel,
      contact: page.contact,
      safetyCode: await safetyCode(page.sender.root),
      previousSafetyCode: page.previousRoot ? await safetyCode(page.previousRoot) : null,
      accountId: page.sender.accountId,
      root: page.sender.root,
    },
  });

  const hostOf = (credential: AccountCredential) => {
    const base = relayOf(credential.apiUrl);
    return base ? new URL(base).host : '';
  };

  const list = async (): Promise<ReceivedPageItem[]> => {
    const items: ReceivedPageItem[] = [];
    for (const credential of await approvedCredentials()) {
      const index = await readIndex(credential);
      for (const page of Object.values(index.pages)) {
        const view = await viewOf(credential.accountId, page, hostOf(credential));
        items.push({ ...view, createdAt: page.receivedAt, answer: page.answer ? { summary: page.answer.summary, submittedAt: page.answer.submittedAt } : null });
      }
    }
    return items.sort((left, right) => right.createdAt - left.createdAt);
  };

  const find = async (id: string) => {
    const parsed = parsePhonePageId(id);
    const credential = parsed ? (await approvedCredentials()).find((entry) => entry.accountId === parsed.accountId) : undefined;
    if (!parsed || !credential) throw notFound();
    const page = (await readIndex(credential)).pages[parsed.shareId];
    if (!page) throw notFound();
    return { credential, page };
  };

  const documentOf = async (credential: AccountCredential, page: PhonePage): Promise<OpenedDocument> => {
    const id = phonePageId(credential.accountId, page.shareId);
    const cached = opened.get(id);
    if (cached) return cached;
    const blob = await documents.get(documentKey(credential.accountId, page.shareId));
    if (!blob) throw notFound();
    const document = readDocument(await openPageDocument(fromBase64Url(page.pageKey), await pageContextDigest(fromBase64Url(page.context)), blob));
    opened.set(id, document);
    return document;
  };

  const get = async (id: string): Promise<ReceivedPage> => {
    const { credential, page } = await find(id);
    const document = await documentOf(credential, page);
    return { ...(await viewOf(credential.accountId, page, hostOf(credential))), title: page.title ?? document.title, source: document.source, answer: page.answer };
  };

  const html = async (id: string) => {
    const { credential, page } = await find(id);
    return (await documentOf(credential, page)).html;
  };

  const notReady = () => refused('This phone\'s account keys are not ready, or pages to the account are off here', 'account_not_ready');

  const answer = async (id: string, input: { data: JsonValue; summary: string }) => {
    const startedAt = phoneAccountGenerations();
    const { credential, page: current } = await find(id);
    if (!input.summary.trim()) throw new SharePageRequestError('summary is required', 400, null);
    if (input.summary.length > MAX_ANSWER_SUMMARY_LENGTH) throw new SharePageRequestError(`The summary is longer than the ${MAX_ANSWER_SUMMARY_LENGTH} characters a page takes`, 413, null);
    if (JSON.stringify(input.data).length > MAX_ANSWER_DATA_LENGTH) throw new SharePageRequestError(`The answer is larger than the ${MAX_ANSWER_DATA_LENGTH} characters a shared page takes`, 413, null);
    const live = await session(credential, startedAt);
    const own = live ? await identity(credential.accountId) : null;
    if (!live || !own) throw notReady();
    await commit(credential, live.alive, async (index) => {
      const page = index.pages[current.shareId];
      if (!page) throw notFound();
      if (page.answer) throw refused('The answer was already sent', null);
      if (!page.wantsAnswer) throw refused('This page does not take an answer', null);
      if (page.status !== 'open' || now() >= page.expiresAt) throw refused('The page no longer takes an answer (expired)', 'page_expired');
      const submittedAt = now();
      const keys = { contextBytes: fromBase64Url(page.context), manifest: fromBase64Url(page.manifest), pageKey: fromBase64Url(page.pageKey) };
      const sent = await answerReceivedPage(live.relay, own, current.shareId, keys, { data: input.data, summary: input.summary, submittedAt });
      if (!sent.ok) {
        page.status = sent.status;
        return;
      }
      page.answer = { summary: input.summary, data: input.data, submittedAt };
      page.status = 'answered';
    });
    announce();
    const result = await get(id);
    if (!result.answer) throw refused(`The page no longer takes an answer (${result.status})`, `page_${result.status}`);
    return result;
  };

  const compare = async (id: string, shown: { accountId: string | null; root: string | null }) => {
    const startedAt = phoneAccountGenerations();
    const { credential, page: current } = await find(id);
    const live = await session(credential, startedAt);
    if (!live) throw notReady();
    const accountId = current.sender.accountId;
    const pinBefore = JSON.stringify((await readIndex(credential)).pins[accountId] ?? null);
    const heads = await fetchAccountHeads(live.api, accountId);
    const directory = await verifyContact(accountId, heads, null);
    await commit(credential, live.alive, async (index) => {
      const page = index.pages[current.shareId];
      if (!page) throw notFound();
      if (shown.root !== page.sender.root || (shown.accountId !== null && shown.accountId !== page.sender.accountId)) {
        throw refused('Their safety code changed meanwhile; compare the new one', 'safety_code_changed');
      }
      if (page.sender.root !== directory.root) throw refused('Their keys changed since this page', 'keys_changed_since_page');
      const pin = index.pins[accountId] ?? null;
      if (JSON.stringify(pin) !== pinBefore) throw refused('Their safety code changed meanwhile; compare the new one', 'safety_code_changed');
      let next = pinOf(directory);
      if (pin && pin.root === directory.root) {
        const advanced = await verifyContact(accountId, heads, pin).catch((error: unknown) => {
          if (error instanceof ContactError) throw refused('Their keys changed since this page', 'keys_changed_since_page');
          throw error;
        });
        next = advanced.head.seq >= pin.head.seq ? pinOf(advanced) : pin;
      }
      index.pins[accountId] = next;
      for (const other of Object.values(index.pages)) {
        if (other.sender.accountId === accountId && other.sender.root === next.root) Object.assign(other, { contact: 'confirmed', previousRoot: null });
      }
    });
    announce();
    return get(id);
  };

  const forget = async (accountId: string, deviceId: string) => {
    const own = { accountId, deviceId };
    forgotten.add(indexAlias(own));
    await serialized(own, async () => {
      const index = await readIndex(own).catch(() => emptyIndex());
      for (const shareId of Object.keys(index.pages)) {
        opened.delete(phonePageId(accountId, shareId));
        await documents.remove(documentKey(accountId, shareId));
      }
      await secrets.remove(indexAlias(own));
    });
    announce();
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };

  return { sync, list, get, html, answer, compare, forget, subscribe };
};

export type PhonePages = ReturnType<typeof createPhonePages>;
