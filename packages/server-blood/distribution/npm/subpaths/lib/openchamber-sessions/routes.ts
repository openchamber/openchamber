import express from 'express';
import * as git from '../git/index.js';
import { binding } from '../../native.js';
import { canBootstrap, createSessionCreator } from '../../session-creation.js';
import { createSessionContinuation } from '../../session-continuation.js';
import { createSessionDirectories } from '../../session-directories.js';
import { createPromptDispatcher } from '../../session-dispatch.js';
import { createSessionSelection } from '../../session-selection.js';
import { OpenChamberControlError, asControlError } from '../openchamber-control/error.js';
import type { ControlErrorDetails } from '../openchamber-control/error.js';
import type { Request, Response } from '../shared/http-contracts.js';
import { asNonEmptyString, hasProperties } from '../shared/guards.js';
import { createArchiveStore } from './archive-store.js';
import { createExtensionSessionLinks } from './extension-session-links.js';
import { createOpenCodeClient as makeOpenCodeClient } from './opencode-client.js';
import { createOpenCodeSessionArchive, createSessionArchive, registerArchivedSessionDeleteRoute } from './session-archive.js';
import { buildLinkedIssuesPatch, parseLinkOperation } from './session-linked-issues.js';
import { withSessionLocation } from './session-location-gate.js';
import { compareAndSetSessionMetadata, registerConditionalMetadataRoute, setSessionMetadata } from './session-metadata-route.js';
import { createOpenCodeSessionMetadata, createSessionMetadataStore, isSessionNotFound } from './session-metadata-store.js';
import { createWorktreeBootstrapWaiter } from './worktree-bootstrap-wait.js';
import { worktreeFields } from './worktree-input.js';
import { createSessionWorktreeMover } from './worktree-move.js';
import { createStartDirectoryResolver } from './worktree-start-directory.js';
import type * as API from '../../../contracts/lib/openchamber-sessions/routes.js';
import type { MetadataDecider, SessionMetadata } from '../../../contracts/lib/openchamber-sessions/session-metadata-store.js';
export type * from '../../../contracts/lib/openchamber-sessions/routes.js';

type Payload = API.SessionPayload;
type Service = ReturnType<typeof API.createOpenChamberSessionService>;
type Rejected = { ok: false; error: string };
const batch = binding<{
  (payload: Payload): { ok: true; ids: string[] } | Rejected;
  (payload: Payload, now: number): { ok: true; ids: string[]; archivedAt: number } | Rejected;
}>('sessionRoutes.batch');
const needsStores = 'openchamber session routes need either both stores or a dataDir';
const fieldsOf = ({ body }: Pick<Request, 'body'>) => hasProperties(body) ? body : body === null ? null : undefined;
const invalid = (message: string) => new OpenChamberControlError(message, 400);
const requireId = (value: string | undefined) => {
  const id = asNonEmptyString(value);
  if (!id) throw invalid('a session id is required');
  return id;
};

function openStores(dependencies: API.SessionServiceDependencies, createOpenCodeClient: NonNullable<API.SessionServiceDependencies['createOpenCodeClient']>) {
  const { archiveStore, sessionMetadataStore, dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders } = dependencies;
  if (archiveStore && sessionMetadataStore) return { archiveStore, sessionMetadataStore };
  if (!dataDir) throw new Error(needsStores);
  return {
    archiveStore: archiveStore || createArchiveStore({ dataDir }),
    sessionMetadataStore: sessionMetadataStore || createSessionMetadataStore({
      dataDir, openCode: createOpenCodeSessionMetadata({ buildOpenCodeUrl, getOpenCodeAuthHeaders, createOpenCodeClient }),
    }),
  };
}

export const createOpenChamberSessionService: typeof API.createOpenChamberSessionService = dependencies => {
  const {
    getSessionDirectoryCanonicalizer = null, chatsScope = null, readSettingsFromDiskMigrated, sanitizeProjects, validateDirectoryPath,
    buildOpenCodeUrl, getOpenCodeAuthHeaders, waitForOpenCodeReady, broadcastGlobalUiEvent, onSessionArchived = null,
    createSessionGoal: createGoal, sessionKnowledgeRuntime = null, worktreeBootstrapStore, hydrateWorktreeCheckout, dataDir = null,
    openCodeArchive = null, persistSessionMetadata = null, updateSessionMetadata = null, createOpenCodeClient = makeOpenCodeClient,
    createWorktree = git.createWorktree, getWorktreeBootstrapStatus = git.getWorktreeBootstrapStatus, disposeWorktreeInstance,
    waitForActiveWorktreeBootstrap = git.waitForActiveWorktreeBootstrap, getBranches = git.getBranches,
    isExistingBranchAvailableLocally = git.isExistingBranchAvailableLocally, stashPush = git.stashPush,
    getPathsWithoutChanges = git.getPathsWithoutChanges, stashApply = git.stashApply, stashDrop = git.stashDrop,
    listStashes = git.listStashes, listWorktreeArchives = git.listWorktreeArchives,
    resolveWorktreeTopLevel = git.resolveWorktreeTopLevel, validateWorktreeDirectory = git.validateWorktreeDirectory,
    resolveAutoSelection = null, isAutoReady = null, readProjectSetup = null,
  } = dependencies;
  const { resolvePrimaryWorktreeRoot } = git;
  const { archiveStore, sessionMetadataStore } = openStores(dependencies, createOpenCodeClient);
  const clientFor = (directory?: string) => createOpenCodeClient({
    baseUrl: buildOpenCodeUrl('/', '').replace(/\/$/, ''), headers: getOpenCodeAuthHeaders(), directory,
  });
  const sessionArchive = createSessionArchive({
    store: archiveStore,
    openCode: openCodeArchive || createOpenCodeSessionArchive({ clientFor }),
    announce: (sessionID, archivedAt) => {
      broadcastGlobalUiEvent?.({ type: 'openchamber:session-archived', properties: { sessionID, archivedAt } });
      onSessionArchived?.(sessionID, archivedAt);
    },
  });

  const broadcastMetadata = (sessionID: string, metadata: SessionMetadata | undefined, directory: string) => {
    const event = { type: 'openchamber:session-metadata', properties: { sessionID, metadata } };
    if (directory) broadcastGlobalUiEvent?.(event, { directory });
    else broadcastGlobalUiEvent?.(event);
  };
  const writeMetadata = async (sessionID: string, patch: SessionMetadata, directory = '') => {
    if (persistSessionMetadata) return persistSessionMetadata(sessionID, patch, { directory });
    const metadata = await sessionMetadataStore.setSessionMetadata(sessionID, patch, { directory });
    broadcastMetadata(sessionID, metadata, directory);
    return metadata;
  };
  const updateMetadata = async (sessionID: string, decide: MetadataDecider, directory = '') => {
    if (updateSessionMetadata !== null) return updateSessionMetadata(sessionID, decide, { directory });
    const result = await sessionMetadataStore.updateSessionMetadata(sessionID, decide, { directory });
    if (result.changed) broadcastMetadata(sessionID, result.metadata, directory);
    return result;
  };

  const directories = createSessionDirectories({
    chatsScope, readSettingsFromDiskMigrated, sanitizeProjects, validateDirectoryPath, readProjectSetup, resolveWorktreeTopLevel,
  });
  const { projectPathFor } = directories;
  const selection = createSessionSelection({ clientFor, readSettingsFromDiskMigrated, isAutoReady });
  const dispatchPrompt = createPromptDispatcher({
    select: selection.select, resolveAutoSelection, createGoal, sessionKnowledgeRuntime,
    storeGoal: async (sessionID, directory, goal) => { await writeMetadata(sessionID, { openchamber: { goal } }, directory); },
  });
  const resolveStartDirectory = createStartDirectoryResolver({ resolveWorktreeTopLevel, validateWorktreeDirectory, getSessionDirectoryCanonicalizer });
  const waitForBootstrap = createWorktreeBootstrapWaiter({
    buildOpenCodeUrl, getOpenCodeAuthHeaders, disposeWorktreeInstance, getWorktreeBootstrapStatus, waitForActiveWorktreeBootstrap,
    bootstrapTimeoutMs: 60_000, setupTimeoutMs: 180_000,
  });
  const create = createSessionCreator({
    ...dependencies, chatsScope, createWorktree, isExistingBranchAvailableLocally, resolveWorktreeTopLevel,
    clientFor, directories, selection, dispatchPrompt, resolveStartDirectory, waitForBootstrap,
  });
  const runExisting = createSessionContinuation({
    ...dependencies, clientFor, directories, selection, dispatchPrompt, sessionArchive, writeMetadata, updateMetadata,
  });
  const setExtensionLinks = createExtensionSessionLinks({
    dataDir, chatsRoot: chatsScope?.root ?? null, readProjects: directories.readProjects,
    registeredProjectPathFor: directories.registeredProjectPathFor,
    readSession: id => clientFor().session.get({ sessionID: id }),
    hasPendingMove: async id => (await clientFor().session.inbox.list({ sessionID: id })).some(item => item.type === 'move'),
    validateDirectoryPath, listWorktreeArchives, resolvePrimaryWorktreeRoot, updateMetadata,
  });
  const mover = createSessionWorktreeMover({
    createWorktree, getBranches, stashPush, getPathsWithoutChanges, stashApply, stashDrop, listStashes, resolvePrimaryWorktreeRoot,
    bootstrapStore: worktreeBootstrapStore, hydrateCheckout: hydrateWorktreeCheckout, resolveWorktreeSetup: directories.worktreeSetupFor,
    waitForWorktreeReady: directory => waitForBootstrap({ directory, bootstrapStore: worktreeBootstrapStore }),
    resolveStartDirectory: async ({ sourceDirectory, worktreeRoot }) =>
      resolveStartDirectory({ projectPath: await projectPathFor(sourceDirectory), worktreeRoot }),
    moveSession: (sessionID, directory) => withSessionLocation(sessionID, () => clientFor().session.move({ sessionID, directory })),
  });

  return {
    create, projectPathFor, archiveStore, sessionArchive, sessionMetadataStore,
    resolveDirectory: async payload => {
      const found = await directories.resolve(payload);
      if (!found.ok) throw new OpenChamberControlError(found.error, found.status || 400);
      return found.directory;
    },
    archive: async (payload = {}) => {
      const request = batch(payload, Date.now());
      if (!request.ok) throw invalid(request.error);
      return sessionArchive.archive(request.ids, request.archivedAt);
    },
    unarchive: async (payload = {}) => {
      const request = batch(payload);
      if (!request.ok) throw invalid(request.error);
      return sessionArchive.unarchive(request.ids);
    },
    setMetadata: (sessionID, payload = {}) => setSessionMetadata(sessionID, payload, writeMetadata),
    compareAndSetMetadata: (sessionID, payload = {}) => compareAndSetSessionMetadata(sessionID, payload, updateMetadata),
    getMetadata: async (sessionID, directory = '') => ({ metadata: await sessionMetadataStore.get(requireId(sessionID), { directory }) }),
    setSessionLinks: async (sessionID, payload = {}) => {
      const id = requireId(sessionID);
      if (payload && payload.extension !== undefined) return setExtensionLinks(id, payload);
      const request = parseLinkOperation(payload);
      if (!request.ok) throw invalid(request.error);
      const decide: MetadataDecider = current => buildLinkedIssuesPatch(current, request.entries, request.linked);
      const { metadata } = await updateMetadata(id, decide, asNonEmptyString(payload?.directory) || '');
      return { metadata };
    },
    send: (sessionID, payload, sender) => runExisting('send', sessionID, payload, sender),
    fork: (sessionID, payload, beforePrompt) => runExisting('fork', sessionID, payload, null, beforePrompt),
    moveToWorktree: async (sessionID, payload = {}) => {
      if (!canBootstrap(dependencies)) throw new OpenChamberControlError('Worktree checkout bootstrap is not available', 501);
      await waitForOpenCodeReady?.(10_000, 250);
      const { name, branchName, startRef, existingBranch } = worktreeFields(payload) ?? {};
      return mover.move({
        sessionId: sessionID, directory: asNonEmptyString(payload.directory), name: asNonEmptyString(name),
        branchName: asNonEmptyString(branchName), startRef: asNonEmptyString(startRef),
        existingBranch: asNonEmptyString(existingBranch), carry: payload.carry,
      });
    },
  };
};

type ErrorBody = { error: string } & Pick<ControlErrorDetails, 'partial' | 'partialAction' | 'sessionId' | 'directory'>;
const sendServiceError = (res: Response, cause: unknown, fallback: string) => {
  const { message, statusCode, partial, partialAction, sessionId, directory } = asControlError(cause, fallback);
  const body: ErrorBody = { error: message };
  if (partial === true) Object.assign(body, { partial, partialAction, sessionId, directory });
  return res.status(Number(statusCode)).json(body);
};

export const registerOpenChamberSessionRoutes: typeof API.registerOpenChamberSessionRoutes = (app, dependencies) => {
  const service: Service = dependencies.sessionService || createOpenChamberSessionService(dependencies);
  const bodyOf = ({ body }: Pick<Request, 'body'>): Payload => hasProperties(body) ? body : {};
  const answer = <Result>(action: string, run: (req: Request) => Promise<Result>) => async (req: Request, res: Response) => {
    try {
      return res.json(await run(req));
    } catch (error) {
      console.error(`[OpenChamberSessions] failed to ${action}:`, error);
      return sendServiceError(res, error, `Failed to ${action}`);
    }
  };
  const json = () => express.json({ limit: '1mb' });
  const root = '/api/openchamber/sessions';
  app.post(root, json(), answer('create session', async req => service.create(bodyOf(req), { titleByUser: true })));
  app.post(`${root}/archive`, json(), answer('archive sessions', async req => service.archive(bodyOf(req))));
  app.get(`${root}/:sessionId/metadata`, answer('read session metadata', async req =>
    service.getMetadata(req.params.sessionId, asNonEmptyString(req.query?.directory) || '')));
  app.post(`${root}/:sessionId/metadata`, json(), answer('store session metadata', async req =>
    service.setMetadata(req.params.sessionId, bodyOf(req))));
  registerConditionalMetadataRoute(app, service.compareAndSetMetadata, sendServiceError);
  registerArchivedSessionDeleteRoute(app, service.sessionArchive.deleteIfArchivedBefore, sendServiceError);
  app.post(`${root}/unarchive`, json(), answer('unarchive sessions', async req => service.unarchive(bodyOf(req))));
  app.post(`${root}/:sessionId/links`, json(), async (req, res) => {
    try {
      return res.json(await service.setSessionLinks(req.params.sessionId, fieldsOf(req)));
    } catch (error) {
      if (isSessionNotFound(error)) return res.status(404).json({ error: 'Session is unavailable.' });
      const fallback = 'Failed to update session links';
      const cause = asControlError(error, fallback);
      if (Number(cause.statusCode) >= 500) console.error('[OpenChamberSessions] failed to update session links:', error);
      return sendServiceError(res, cause, fallback);
    }
  });
  app.post(`${root}/:sessionId/send`, json(), answer('send session', async req => service.send(req.params.sessionId, fieldsOf(req))));
  app.post(`${root}/:sessionId/fork`, json(), answer('fork session', async req => service.fork(req.params.sessionId, fieldsOf(req))));
};
