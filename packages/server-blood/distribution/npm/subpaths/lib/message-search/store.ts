import { z } from 'zod';
import { binding } from '../../native.js';
import { isNumber, isString } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/message-search/store.js';
import type { SqliteConnection } from './sqlite.js';
export type { AsyncMessageSearchStore, IndexedMessage, MessageSearchStore, MessageSearchStoreLike, SessionSearchTotals } from '../../../contracts/lib/message-search/store.js';

type Store = API.MessageSearchStore;
type Row = NonNullable<ReturnType<SqliteConnection['get']>>;
type Value = Row[string];
type Values = NonNullable<Parameters<SqliteConnection['run']>[1]>;
type SessionQuery = Parameters<Store['searchSessions']>[0];
type SessionPage = ReturnType<Store['searchSessions']>;
type Scan = { sql: string; params: Values };
type Write = 'archive' | 'rename' | 'move' | 'clear' | 'forget' | 'restart' | 'user' | 'assistant' | 'synced' | 'complete' | 'optimize';

export const MATCH_START = '\uE000';
export const MATCH_END = '\uE001';
export const toSearchTerms: typeof API.toSearchTerms = binding<typeof API.toSearchTerms>('messageSearch.terms');
export const toMatchExpression: typeof API.toMatchExpression = binding<typeof API.toMatchExpression>('messageSearch.match');
export const countMatches: typeof API.countMatches = binding<typeof API.countMatches>('messageSearch.count');
const snippet = binding<(text: Value | undefined, terms: readonly string[], radius: number) => string>('messageSearch.snippet');
export const buildSnippet: typeof API.buildSnippet = (text, terms, radius = 90) => snippet(text, terms, radius);

const open = binding<(db: SqliteConnection) => void>('messageSearch.open');
const close = binding<(db: SqliteConnection, options: Parameters<Store['close']>[0]) => void>('messageSearch.close');
const session = binding<(db: SqliteConnection, id: string) => ReturnType<Store['readSession']>>('messageSearch.session');
const upsert = binding<(db: SqliteConnection, row: Parameters<Store['upsertSession']>[0]) => void>('messageSearch.upsert');
const write = binding<(db: SqliteConnection, change: Write, values: Values) => void>('messageSearch.write');
const put = binding<(db: SqliteConnection, rows: Parameters<Store['putMessages']>[0]) => void>('messageSearch.put');
const ids = binding<(db: SqliteConnection) => ReturnType<Store['sessionIds']>>('messageSearch.ids');
const counts = binding<(db: SqliteConnection) => ReturnType<Store['counts']>>('messageSearch.counts');
const search = binding<(db: SqliteConnection, query: Parameters<Store['search']>[0]) => ReturnType<Store['search']>>('messageSearch.search');
const newest = binding<(query: SessionQuery) => Scan>('messageSearch.newest');
const pick = binding<(scan: Scan, row: Row, limit: number, skip: (row: Row) => boolean) => boolean>('messageSearch.pick');
const hitsOf = binding<(db: SqliteConnection, query: SessionQuery, scan: Scan) => SessionPage['hits']>('messageSearch.hits');
const tally = binding<(query: SessionQuery) => Scan>('messageSearch.tally');
const tallyRow = binding<(scan: Scan, row: Row) => void>('messageSearch.tallyRow');
const totalsOf = binding<(db: SqliteConnection, scan: Scan, exclude: string[]) => SessionPage['totals']>('messageSearch.totals');

const bigint = z.bigint();
const isBigInt = (value: Value | undefined): value is bigint => bigint.safeParse(value).success;
function atOrAfter(value: Value | undefined, cursor: string) {
  if (isString(value) || value instanceof Uint8Array) return String(value) >= cursor;
  if (!isBigInt(value)) return Number(value) >= Number(cursor);
  try { return value >= BigInt(cursor); } catch { return false; }
}
const pagedAlready = (before: SessionQuery['before']) => ({ createdAt, sessionId }: Row) => {
  if (!before) return false;
  const newer = isNumber(createdAt) || isBigInt(createdAt) ? createdAt > before.createdAt : Number(createdAt) > before.createdAt;
  return newer || (createdAt === before.createdAt && atOrAfter(sessionId, before.sessionId));
};

export const openMessageSearchStore: typeof API.openMessageSearchStore = db => {
  open(db);
  return {
    readSession: id => session(db, id),
    upsertSession: row => upsert(db, row),
    setArchiveState: (id, at) => write(db, 'archive', [at ?? null, id]),
    renameSession: (id, title) => write(db, 'rename', [title, id]),
    moveSession: (id, directory) => write(db, 'move', [directory, id]),
    resetSession: (id, revertId) => db.transaction(() => {
      write(db, 'clear', [id]);
      write(db, 'restart', [revertId, id]);
    }),
    deleteSession: id => db.transaction(() => {
      write(db, 'clear', [id]);
      write(db, 'forget', [id]);
    }),
    putMessages(rows) { if (rows.length) db.transaction(() => put(db, rows)); },
    setCursor: (id, role, cursor, anchor) => write(db, role === 'user' ? 'user' : 'assistant', [cursor, anchor, id]),
    markSynced: (id, at) => write(db, 'synced', [at, id]),
    sessionIds: () => ids(db),
    counts: () => counts(db),
    markLifecycleComplete: () => write(db, 'complete', []),
    search: ({ order = 'desc', ...query }) => search(db, { ...query, order }),
    searchSessions: query => db.transaction(() => {
      const page = newest(query);
      const skip = pagedAlready(query.before);
      for (const row of db.iterate(page.sql, page.params)) if (pick(page, row, query.limit, skip)) break;
      const hits = hitsOf(db, query, page);
      if (!query.withTotals) return { hits, totals: null };
      const scan = tally(query);
      for (const row of db.iterate(scan.sql, scan.params)) tallyRow(scan, row);
      return { hits, totals: totalsOf(db, scan, query.exclude ?? []) };
    }),
    optimizeFts: () => write(db, 'optimize', []),
    close: options => close(db, options),
  };
};
