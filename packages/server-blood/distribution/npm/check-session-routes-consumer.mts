import { createOpenChamberSessionService, registerOpenChamberSessionRoutes } from '@openchamber/web/server/lib/openchamber-sessions/routes.js';
import type { CreateResult, ExistingResult, SessionCreatedEvent, SessionPayload, SessionServiceDependencies } from '@openchamber/web/server/lib/openchamber-sessions/routes.js';

declare const dependencies: SessionServiceDependencies;
const service = createOpenChamberSessionService({
  ...dependencies,
  emitSessionCreatedEvent: (event: SessionCreatedEvent) => { event.sessionID.trim(); },
  indexCreated: session => { session.id.trim(); },
});
const payload: SessionPayload = { directory: '/repo', prompt: 'hello', model: 'openai/gpt' };
const created: CreateResult = await service.create(payload, { titleByUser: true, authority: 'full', beforePrompt: async id => { id.trim(); } });
const sent: ExistingResult = await service.send(created.sessionId, payload, 'ses_sender');
const forked: ExistingResult = await service.fork(sent.sessionId, payload, id => { id.trim(); });
const baseline: string | null | undefined = forked.baselineIdleRecordId;
const { archived, failedIds } = await service.archive({ ids: [forked.sessionId] });
const stamp: number | undefined = archived[0]?.archivedAt;
const state: 'active' | 'archived' | 'unknown' = await service.sessionArchive.archiveState(created.sessionId);
const { metadata, conflict } = await service.compareAndSetMetadata(created.sessionId, { expected: {}, patch: {} });
const moved = await service.moveToWorktree(created.sessionId, { worktree: { name: 'side' } });
const carried: string[] = moved.carried;
declare const app: Parameters<typeof registerOpenChamberSessionRoutes>[0];
registerOpenChamberSessionRoutes(app, { ...dependencies, sessionService: service });
// @ts-expect-error A session id is text.
await service.moveToWorktree(1);
export { baseline, carried, conflict, failedIds, metadata, stamp, state };
