import { createOpenChamberControlService, type ControlDependencies, type ControlOptions } from '@openchamber/web/server/lib/openchamber-control/service.js';
import { registerOpenChamberControlRoutes, type ControlRoutesOptions } from '@openchamber/web/server/lib/openchamber-control/routes.js';
import { createSessionFolderActions, normalizeFolderPath, worktreeFolderMemberId,
  type SessionFolderActionsDependencies, type FolderPlacement, type FolderRef, type FolderTarget } from '@openchamber/web/server/lib/openchamber-control/session-folders.js';

declare const dependencies: ControlDependencies;
declare const app: Parameters<typeof registerOpenChamberControlRoutes>[0];
declare const deps: SessionFolderActionsDependencies;
const service = createOpenChamberControlService(dependencies);
const routes: ControlRoutesOptions = { controlService: service, hubCallerOf: async req => { req.once('close', () => {}); return null; } };
registerOpenChamberControlRoutes(app, routes);
const opts: ControlOptions = { signal: new AbortController().signal, contextSessionId: 's', bindWake(id) { id.toUpperCase(); } };
await service.execute('projects.list', {}, '/repo', opts);
const dir: string | null = await service.resolveSessionDirectory('s');
const interrupted: boolean = await service.stopSession('s');
const released: void = service.releaseAnswerWaits('s');
const calls = createSessionFolderActions(deps);
const created = await calls.createWithFolder({ input: { folder: 'alpha' }, contextDirectory: dir, ownWork: false,
  create: async () => ({ sessionId: 's', opaque: Symbol('opaque') }) });
const opaque: symbol = created.opaque;
const ref: FolderRef | undefined = created.folder;
const placement: FolderPlacement = { scopeKey: normalizeFolderPath(dir) ?? '', folder: ref ?? null, explicit: true };
const target: FolderTarget = { kind: 'worktree', directory: '/repo', memberId: worktreeFolderMemberId('/repo') ?? '' };
await calls.execute('folder.list', {}, placement.scopeKey);
const moved = await calls.moveWithFolder({ sessionId: 's', directory: dir, contextDirectory: dir, input: {},
  move: async () => ({ worktree: { path: target.directory }, opaque }) });
const retained: symbol = moved.opaque;
// @ts-expect-error a move requires a session id
await calls.moveWithFolder({ directory: dir, contextDirectory: dir, input: {}, move: async () => ({}) });
void [retained, interrupted, released];
