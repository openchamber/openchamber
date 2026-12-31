import path from 'node:path';
import fs from 'node:fs/promises';
import { OpenCode, type FormInfo, type SessionInfo } from '@opencode/client';
import { binding } from '../../native.js';
import { asNonEmptyString } from '../shared/guards.js';
import { OpenChamberControlError, asControlError, controlErrorFields } from './error.js';
import { assertSessionActionExistingBranch } from './existing-branch.js';
import { checkDispatchFlags } from './dispatch-flags.js';
import { OPENCHAMBER_ALL_ACTIONS, OPENCHAMBER_KNOWLEDGE_ACTIONS } from './actions.js';
import { writeScreenshot } from './screenshots.js';
import { createProjectKnowledgeActions } from './project-knowledge.js';
import { createPageAnswers, createRenderPageAction, isAgentPrompt } from './render-page.js';
import { completeFormAnswer } from './form-answer.js';
import { createImageGenerationAction } from './generate-image.js';
import { createSecretRequests } from './secret-request.js';
import { createUsageReadAction } from './usage-read.js';
import { createTerminalReadAction } from './terminal-read.js';
import { dispatchWait, dispatchWatch } from './waits.js';
import { createModelSearch, modelPreferences } from './model-search.js';
import { NOT_REMOTE } from './remote-children.js';
import { HOLDER_AGENT_ACTIONS, TARGETED_AGENT_ACTIONS } from '../nodes/agent-actions.js';
import { createAgentToolGate } from './agent-tool-gate.js';
import { createWaitingOn } from './waiting-on.js';
import { createWorkNamer } from '../openchamber-sessions/work-naming.js';
import { CHATS_SCOPE_PUBLIC_ID } from '../scheduled-tasks/chats-scope.js';
import { readWorkSettings } from '../session-work/settings.js';
import { createWorkMembership } from '../session-work/membership.js';
import { createSessionListing, positiveInteger } from './session-listing.js';
import { listedSession } from './listed-session.js';
import { isPinnedMetadata, userStatePatch } from '../session-work/state.js';
import { remoteAssignments, routeAssignments } from './assignment-routing.js';
import { resolveUploadFiles, UploadRefusedError } from '../browser-control/uploads.js';
import { createResultReturns } from './result-returns.js';
import { connectProviderRecovery, recoveryHandoff, sessionPayload } from './session-handoff.js';
import { createWorkerGate } from './squad-worker.js';
import { createSessionFolderActions } from './session-folders.js';
import { buildScheduledTask, patchScheduledTask, scheduleProject } from './schedule-input.js';
import { extractTextMessages, type TextMessage } from './session-text-messages.js';
import type { ControlClient } from './opencode-client.js';
import type { ControlInput, ControlOptions, PublicSessionStatus, SessionActionResult } from './contracts.js';
import type * as Service from '../../../contracts/lib/openchamber-control/service.js';
export type { ControlOptions, ControlDependencies } from '../../../contracts/lib/openchamber-control/service.js';

type Create = typeof Service.createOpenChamberControlService;
type API = ReturnType<Create>;
type Statuses = Awaited<ReturnType<ControlClient['session']['active']>>;
type Listing = Parameters<typeof createSessionListing>[0];
type Waits = ReturnType<typeof createWaitingOn>;
type Project = { id: string; path: string; label: string };
type Settings = Awaited<ReturnType<Service.ControlDependencies['readSettingsFromDiskMigrated']>>;
interface BaseDependencies extends Service.ControlDependencies {
  path: typeof path;
  CHATS_SCOPE_PUBLIC_ID: string;
  OpenChamberControlError: typeof OpenChamberControlError;
  asControlError: typeof asControlError;
  isHiddenSession: NonNullable<Service.ControlDependencies['isHiddenSession']>;
}
interface IdleDependencies {
  sessionMessages: (client: ControlClient, id: string, role: string, limit?: number, offset?: number) => Promise<TextMessage[]>;
  sessionStatus: (client: ControlClient, id: string) => Promise<PublicSessionStatus>;
  wait: (ms: number, signal?: AbortSignal) => Promise<void>;
  now: () => number;
  OpenChamberControlError: typeof OpenChamberControlError;
}
const run = binding<(deps: BaseDependencies, action: string, input: ControlInput, context: ControlInput['directory'], options: ControlOptions, auto?: true) => Promise<object>>('controlService.run');
const scope = binding<(deps: BaseDependencies, input: ControlInput) => void>('controlService.singleScope');
const projectList = binding<{
  (deps: BaseDependencies, settings: Settings): { projects: Project[] };
  (deps: BaseDependencies, settings: Settings, id: string): string;
}>('controlService.projects');
const directory = binding<(client: ControlClient, id: string, detail: SessionInfo | null) => Promise<string | null>>('controlService.directory');
const messages = binding<(extract: typeof extractTextMessages, client: ControlClient, id: string, role: string, limit?: number, offset?: number) => Promise<TextMessage[]>>('controlService.messages');
const idle = binding<(deps: IdleDependencies, client: ControlClient, id: string, seconds: ControlInput['timeout'], signal?: AbortSignal, result?: SessionActionResult, started?: number) => Promise<PublicSessionStatus>>('controlService.idle');
const active = binding<(deps: BaseDependencies, statuses: Statuses) => Statuses>('controlService.active');
const status = binding<(waits: Waits, statuses: Statuses, id?: string) => Promise<PublicSessionStatus>>('controlService.publicStatus');
const archive = binding<(session: SessionInfo, entry: number | null | undefined, remove: typeof omit) => SessionInfo>('controlService.archive');
const unread = binding<(items: Awaited<ReturnType<ControlClient['session']['inbox']['list']>>, prompt: typeof isAgentPrompt) => boolean>('controlService.inbox');
const answerError = binding<{ (deps: BaseDependencies, cause: unknown): never; (deps: BaseDependencies, cause: unknown, skipGone: true): void }>('controlService.answerError');
const actions = new Set(OPENCHAMBER_ALL_ACTIONS);
const enabled = async () => true;
function omit(source: SessionInfo | SessionActionResult, ...keys: string[]) {
  const copy = { ...source };
  for (const key of keys) Reflect.deleteProperty(copy, key);
  return copy;
}

export const createOpenChamberControlService: Create = dependencies => {
  const { readSettingsFromDiskMigrated: readSettings, sessionService, sessionFoldersStore, chatsScope,
    readPendingRequests = () => ({}), isHiddenSession = () => false, chatRoots = [], archiveStore,
    workNaming, createClient = OpenCode.make, now = Date.now, loadQuota, dispatchResults = null,
    laterPages = null, onPageWaitChange = () => {}, sleep = ms => new Promise<void>(resolve => setTimeout(resolve, ms)),
    isOpenCodeDirectoryTrusted = null, waitForOpenCodeReady, getOpenCodeAuthHeaders, buildOpenCodeUrl } = dependencies;
  const base = { ...dependencies, path, CHATS_SCOPE_PUBLIC_ID, OpenChamberControlError, asControlError, isHiddenSession };
  const getClient = async (dir?: string | null): Promise<ControlClient> => {
    if (dir && isOpenCodeDirectoryTrusted && !await isOpenCodeDirectoryTrusted(dir)) {
      throw new OpenChamberControlError(`OpenCode is paused for ${dir}: its configuration runs plugins or commands the user has not trusted. Ask the user to open the folder in OpenChamber and trust it.`, 403);
    }
    if (waitForOpenCodeReady) await waitForOpenCodeReady(10_000, 250);
    const baseUrl = new URL(buildOpenCodeUrl('/api/info', '')).origin;
    const headers = { ...getOpenCodeAuthHeaders(), ...(dir && { 'x-opencode-directory': encodeURIComponent(dir) }) };
    return createClient({ baseUrl, headers, fetch });
  };
  const readSession = async (sessionID: string) => (await getClient()).session.get({ sessionID });
  const resolveSessionDirectory: API['resolveSessionDirectory'] = async sessionID => {
    try {
      const client = await getClient();
      const detail = await Promise.resolve().then(() => client.session.get({ sessionID })).catch(() => null);
      return await directory(client, sessionID, detail);
    } catch { return null; }
  };
  const sessionClient = async (id: string) => {
    const dir = await resolveSessionDirectory(id);
    if (!dir) throw new OpenChamberControlError(`Session not found: ${id}`, 404);
    return getClient(dir);
  };
  const assertSessionExists = async (client: ControlClient, sessionID: string) => {
    try { return await client.session.get({ sessionID }); }
    catch (error) {
      const tag = controlErrorFields(error)?._tag;
      if (tag === 'SessionNotFoundError' || tag === 'InvalidRequestError') {
        throw new OpenChamberControlError(`Session not found: ${sessionID}`, 404, { code: 'session_not_found' });
      }
      throw new OpenChamberControlError(`Could not check whether session ${sessionID} exists: ${error instanceof Error ? error.message : String(error)}`, 503);
    }
  };
  const withArchiveEntry = async (session: SessionInfo) => archiveStore && session?.id
    ? archive(session, await archiveStore.entry(session.id), omit) : session;
  const activeSessions = async (client: ControlClient) => active(base, await client.session.active());
  const waits = createWaitingOn({ readPendingRequests, isRunning: async id => Boolean((await activeSessions(await getClient()))[id]) });
  const sessionStatus = async (client: ControlClient, id: string) => status(waits, await activeSessions(client), id);
  const sessionMessages = messages.bind(undefined, extractTextMessages);
  function wait(ms: number, signal?: AbortSignal) {
    if (!signal) return sleep(ms);
    return new Promise<void>((resolve, reject) => {
      const abort = () => reject(new OpenChamberControlError('OpenChamber action was cancelled', 499));
      if (signal.aborted) return abort();
      signal.addEventListener('abort', abort, { once: true });
      sleep(ms).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    });
  }
  const waitForIdle = idle.bind(undefined, { sessionMessages, sessionStatus, wait, now, OpenChamberControlError });
  const waitResult = async (result: SessionActionResult, input: ControlInput, started: number, signal?: AbortSignal) => {
    const client = await getClient(result.directory);
    const sessionStatus = await waitForIdle(client, result.sessionId, input.timeout, signal, result, started);
    if (input.lastAssistant !== true) return { sessionStatus };
    const [lastAssistantMessage = null] = await sessionMessages(client, result.sessionId, 'assistant', 1);
    return { lastAssistantMessage, sessionStatus };
  };
  const readSessionWorkSettings = async () => readWorkSettings(await readSettings().catch(() => null));
  const workMembership = createWorkMembership({ chatRoots });
  const hubStatus = async (client: ControlClient, sessionId: string, directory: string, record: SessionInfo) => {
    const work = await readSessionWorkSettings();
    const current = await sessionStatus(client, sessionId).catch(() => ({ type: 'unknown' }));
    const session = listedSession(await withArchiveEntry(record), work.enabled
      ? { membership: workMembership, pinnedInWork: work.pinnedInWork, doneHint: work.doneHint } : null);
    return { sessionId, directory, sessionStatus: current, session };
  };
  const assertSingleScope = (input: ControlInput) => scope(base, input);
  const resolveReadDirectory: Listing['resolveReadDirectory'] = async (input, context) => {
    assertSingleScope(input);
    const projectId = asNonEmptyString(input.projectId);
    return projectId ? sessionService.resolveDirectory({ projectId }) : asNonEmptyString(input.directory) || asNonEmptyString(context);
  };
  const sessionFolderActions = sessionFoldersStore ? createSessionFolderActions({
    store: sessionFoldersStore, chatsRoot: chatsScope?.root ?? null, chatRoots, resolveSessionDirectory,
    resolveWorktreeRoot: dependencies.resolveWorktreeRoot,
    resolveProjectById: async id => projectList(base, await readSettings(), id),
    resolveProjectPath: async dir => sessionService?.projectPathFor instanceof Function ? sessionService.projectPathFor(dir) : dir,
  }) : null;
  const ownSessions = createSessionListing({ assertSingleScope, resolveReadDirectory, readSessionWorkSettings,
    getClient, activeSessions, asPublicStatus: (statuses, id) => status(waits, statuses, id), withArchiveEntry,
    isHiddenSession, workMembership, assertSessionExists, sessionService,
    updateSessionMetadata: dependencies.updateSessionMetadata ?? null, boundWaits: dispatchResults });
  const workNamer = workNaming ? createWorkNamer({ ...workNaming,
    getSession: async sessionID => (await getClient()).session.get({ sessionID }).catch(() => null),
    renameSession: async (sessionID, title) => { await (await getClient(await resolveSessionDirectory(sessionID))).session.update({ sessionID, title }); },
    createError: (message, code) => new OpenChamberControlError(message, code),
  }) : null;
  const hasUnreadChat = async (sessionID: string) => {
    try { return unread(await (await getClient()).session.inbox.list({ sessionID }), isAgentPrompt); }
    catch (cause) {
      console.warn('[render.page] could not read the session inbox:', controlErrorFields(cause)?.message ?? cause);
      return false;
    }
  };
  const pageAnswers = createPageAnswers({ onWaitChange: onPageWaitChange });
  const secretRequests = createSecretRequests({ isEnabled: dependencies.isSecretToolEnabled ?? enabled,
    files: dependencies.secretFiles ?? null, saved: dependencies.savedSecrets ?? null, onWaitChange: onPageWaitChange, hasUnreadChat });
  const renderPage = createRenderPageAction({ isEnabled: dependencies.isRenderToolEnabled ?? enabled,
    pageAnswers, hasUnreadChat, readSession, laterPages, sharePages: dependencies.sharePages ?? null });
  const knowledgeActions = createProjectKnowledgeActions({ projectContextRuntime: dependencies.projectContextRuntime ?? null,
    resolveProjectContextId: dependencies.resolveProjectContextId ?? null, isEnabled: dependencies.isKnowledgeToolEnabled ?? enabled,
    showPlan: dependencies.showPlan ?? null, resolveDirectory: input => sessionService.resolveDirectory(input) });
  const resultReturns = createResultReturns({ dispatchResults, readSession });
  connectProviderRecovery(dispatchResults, sessionService);
  const remoteChildren = remoteAssignments(dependencies, async id => assertSessionExists(await getClient(), id),
    id => sessionService.archive({ ids: [id] }), async (sessionID: string) => (await (await getClient()).session.interrupt({ sessionID })).interrupted === true);
  const worker = createWorkerGate(dependencies.poolRuntime);
  const runtime = {
    ...base, actions, OPENCHAMBER_KNOWLEDGE_ACTIONS, TARGETED_AGENT_ACTIONS, HOLDER_AGENT_ACTIONS, NOT_REMOTE,
    waitResult, waitForIdle, sessionMessages, sessionStatus, getClient, assertSessionExists, resolveSessionDirectory,
    hubStatus, resolveReadDirectory, readSessionWorkSettings, workMembership, userStatePatch, isPinnedMetadata,
    archivedSession: async (id: string) => withArchiveEntry(await assertSessionExists(await getClient(), id)),
    isWorktreePinned: dependencies.isWorktreePinned ?? (async () => false), isOpenCodeDirectoryTrusted,
    projects: async () => projectList(base, await readSettings()), modelPreferences, remoteChildren, worker, now, omit,
    agentTools: createAgentToolGate(dependencies), sessionFolderActions, ownSessions, workNamer, waits, knowledgeActions,
    renderPage, secretRequests, dispatchResults, resultReturns, checkDispatchFlags, assertSessionActionExistingBranch,
    sessionPayload, recoveryHandoff, positiveInteger, buildScheduledTask, patchScheduledTask, scheduleProject,
    dispatchWait, dispatchWatch, prWatch: dependencies.prWatch ?? null, extensionWaits: dependencies.extensionWaits ?? null,
    generateImage: createImageGenerationAction({ getClient, readSettings, fsPromises: dependencies.imageFsPromises ?? fs }),
    readUsage: loadQuota ? createUsageReadAction({ readSettings, loadQuota }) : null,
    readTerminal: createTerminalReadAction({ readSettings, getTerminalRuntime: dependencies.getTerminalRuntime ?? null }),
    searchModels: createModelSearch({ getClient, readSettings }), writeScreenshot,
    uploadFiles: async (request: Parameters<typeof resolveUploadFiles>[0]) => {
      try { return await resolveUploadFiles(request); }
      catch (cause) {
        if (cause instanceof UploadRefusedError) throw new OpenChamberControlError(cause.message, 400);
        throw cause;
      }
    },
    beforePrompt: (wake: NonNullable<ControlOptions['bindWake']>) => async (id: string) => wake(id),
    carry: async <Result>(namer: NonNullable<typeof workNamer>, request: Parameters<NonNullable<typeof workNamer>['carryToWorktree']>[0], result: Result) => {
      await namer.carryToWorktree(request).catch(cause => console.warn('Failed to carry the task name into the new worktree:', cause instanceof Error ? cause.message : String(cause)));
      return result;
    },
  };
  return {
    execute: routeAssignments(dependencies, worker, async (action, input, context, options, auto) => {
      try { return await run(runtime, action, input, context, options, auto); }
      catch (cause) { throw asControlError(cause, `Failed to execute ${action || 'OpenChamber action'}`); }
    }, readSession),
    assertWorkerAction: worker.assertAllowed, resolveSessionDirectory,
    answerPage(input) {
      try { return pageAnswers.answer(input); }
      catch (cause) {
        if (laterPages && controlErrorFields(cause)?.statusCode === 404) return laterPages.answer(input);
        throw cause;
      }
    },
    answerSecret: secretRequests.answer, secretFields: secretRequests.fields, isSecretWaiting: secretRequests.isWaiting,
    forgetSavedSecret: secretRequests.forgetSaved,
    releaseAnswerWaits(id) { pageAnswers.release(id); secretRequests.release(id); },
    async stopSession(sessionID) {
      const client = await sessionClient(sessionID);
      try { return (await client.session.interrupt({ sessionID }))?.interrupted === true; }
      catch (cause) { return answerError(base, cause); }
    },
    async answerPermission({ sessionID, requestID, decision, message }) {
      const client = await sessionClient(sessionID);
      try { await client.permission.reply({ sessionID, requestID, decision, ...(message && { message }) }); }
      catch (cause) { answerError(base, cause); }
    },
    async answerForm({ sessionID, formID, answer, message }) {
      const client = await sessionClient(sessionID);
      try {
        const api = client.session.form;
        if (!answer) await api.cancel({ sessionID, formID, ...(message && { message }) });
        else {
          const form = await api.get({ sessionID, formID });
          await api.reply({ sessionID, formID, answer: completeFormAnswer(form?.fields, answer) });
        }
      } catch (cause) { answerError(base, cause); }
    },
    async dismissOpenForms(sessionID) {
      const client = await sessionClient(sessionID);
      const api = client.session.form;
      let forms: (FormInfo & { state?: { status?: string } })[];
      try { forms = await api.list({ sessionID }); }
      catch (cause) { return answerError(base, cause); }
      if (!Array.isArray(forms)) return;
      for (const form of forms) {
        if (!asNonEmptyString(form?.id) || (form.state && form.state.status !== 'pending')) continue;
        try { await api.cancel({ sessionID, formID: form.id }); }
        catch (cause) { answerError(base, cause, true); }
      }
    },
  };
};
