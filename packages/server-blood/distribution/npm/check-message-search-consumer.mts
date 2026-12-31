import type { MessageRole, MessageSearchRouteRuntime, SessionCursor } from '@openchamber/web/server/lib/message-search/contracts.js';
import { createMessageSearchIndexer, type IndexerOptions } from '@openchamber/web/server/lib/message-search/indexer.js';
import { registerMessageSearchRoutes } from '@openchamber/web/server/lib/message-search/routes.js';
import { createMessageSearchRuntime } from '@openchamber/web/server/lib/message-search/runtime.js';
import { loadSqliteOpener } from '@openchamber/web/server/lib/message-search/sqlite.js';
import type { WorkerCall, WorkerValueReply } from '@openchamber/web/server/lib/message-search/store-worker.js';
import { MATCH_END, MATCH_START, buildSnippet, countMatches, openMessageSearchStore, toMatchExpression, toSearchTerms, type MessageSearchStoreLike } from '@openchamber/web/server/lib/message-search/store.js';
import { createIdleClosingStore, openMessageSearchWorkerStore } from '@openchamber/web/server/lib/message-search/worker-store.js';

declare const runtimeOptions: Parameters<typeof createMessageSearchRuntime>[0];
declare const indexerOptions: Omit<IndexerOptions, 'store'>;
declare const app: Parameters<typeof registerMessageSearchRoutes>[0];
const open = loadSqliteOpener();
if (!open) throw new Error('SQLite is unavailable');
const role: MessageRole = 'user';
const sync = openMessageSearchStore(open('index.sqlite', { immediate: true }));
sync.putMessages([{ id: 'm', sessionId: 's', role, createdAt: 1, text: 'hello there' }]);
const match: string | null = toMatchExpression('hello');
const page = sync.searchSessions({ match: match ?? '', limit: 5, withTotals: true });
const byDirectory: Record<string, number | string> | undefined = page.totals?.byDirectory;
const snippet: string = buildSnippet(page.hits[0]?.text, toSearchTerms('hello'), 40);
const parts: string[] = snippet.split(MATCH_START).flatMap(part => part.split(MATCH_END));
const matches: number = countMatches(snippet, parts);
const idle = await createIdleClosingStore(() => openMessageSearchWorkerStore('index.sqlite', open, {
  onUnexpectedExit: error => console.error(error.message),
}), { idleMs: 1000 });
const like: MessageSearchStoreLike = idle;
const indexer = createMessageSearchIndexer({ ...indexerOptions, store: like });
await indexer.syncSession('s', '/repo', { retried: true });
const { backfill: { queued } } = await indexer.status();
const runtime = createMessageSearchRuntime(runtimeOptions);
const routed: MessageSearchRouteRuntime = runtime;
registerMessageSearchRoutes(app, { messageSearchRuntime: routed });
const before: SessionCursor = { createdAt: 1, sessionId: 's' };
const found = await runtime.searchSessions({ query: 'hello', limit: queued + matches, before });
if (found?.status === 'ok') console.log(found.totals?.sessions, found.next?.sessionId, found.index.lifecycleComplete, byDirectory);
const call: WorkerCall = { id: 1, method: 'markSynced', args: ['s', null] };
const reply: WorkerValueReply = { id: call.id, ok: true, method: 'sessionIds', value: ['s'] };
if (reply.method === 'sessionIds') console.log(reply.value.length);
// @ts-expect-error A role outside the index is rejected.
sync.search({ match: '', limit: 1, role: 'reasoning' });
// @ts-expect-error The setting takes a boolean.
await runtime.setEnabled('yes');
await idle.close({ reclaimSpace: true });
sync.close();
