import { createSessionRuntime, RESTART_RESUME_GRACE_MS } from '@openchamber/web/server/lib/opencode/session-runtime.js';
import type { OpenCodeRequests, PendingRequests, ReadLocalPendingRequests, SessionContextReading, SessionRuntimeDependencies,
  SessionRuntimeEvent, SessionState, SessionStateMetadata, SessionStateSnapshot, WaitingPageChange,
} from '@openchamber/web/server/lib/opencode/session-runtime.js';

const events: SessionRuntimeEvent[] = [];
const options: SessionRuntimeDependencies = { broadcastEvent: event => events.push(event), readTurnStart: async () => null };
const runtime: ReturnType<typeof createSessionRuntime> = createSessionRuntime(options);
runtime.processOpenCodeSsePayload({ type: 'session.status', properties: { sessionID: 's', status: { type: 'busy' } } }, { spaceId: null });
const state: SessionStateSnapshot | undefined = runtime.getSessionStateSnapshot(true).s;
const metadata: SessionStateMetadata = state?.metadata ?? {};
const full: SessionState = { status: 'busy', lastUpdateAt: 1, lastEventAt: 1, metadata };
const empty: OpenCodeRequests = { permissions: [], forms: [] };
const read: ReadLocalPendingRequests = async ids => new Map(ids.map(id => [id, empty]));
const unconfirmed: Set<string> | null = await runtime.reconcileLocalPendingRequests(read, new AbortController().signal);
if (unconfirmed) runtime.hasRunnableSession(unconfirmed);
const page: WaitingPageChange = { type: 'waiting', sessionId: 's', callId: 'c' };
runtime.trackWaitingPage(page);
const waiting: PendingRequests | undefined = runtime.getPendingBlockingRequestsSnapshot().s;
const reading: SessionContextReading | undefined = runtime.getSessionContextSnapshot().s;
if (reading?.state === 'measured') reading.tokens.toFixed();
for (const event of events) if (event.type === 'session.error') event.properties.error.message.trim();
const confirmed: boolean = runtime.confirmRemoteStatus('m', 's', full.status, RESTART_RESUME_GRACE_MS);
// @ts-expect-error A session id is required.
runtime.getRunningTurnStart();
runtime.dispose();
export { confirmed, waiting };
