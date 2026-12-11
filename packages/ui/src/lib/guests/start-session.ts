import { toast } from 'sonner';
import type {
  AttachIssueRequest,
  HostRequestErrorCode,
  PromptRequest,
  PromptResult,
  SessionLinkRequest,
  SessionUnlinkRequest,
  StartSessionRequest,
  StartSessionResult,
  GuestWorktree,
} from '@openchamber/sdk';
import { HostRequestError, clampPromptRequest, clampStartSessionRequest } from '@openchamber/sdk';

import type { I18nKey, I18nParams } from '@/lib/i18n';
import { generateBranchSlug } from '@/lib/git/branchNameGenerator';
import { buildLinkedGuestIssue, type LinkedGuestIssue } from '@/lib/linkedIssues';
import { captureDefaultSendSelection } from '@/lib/defaultSendSelection';
import { resolveProjectRef } from '@/lib/worktreeSessionCreator';
import { createWorktreeWithDefaults } from '@/lib/worktrees/worktreeCreate';
import { waitForWorktreeBootstrap } from '@/lib/worktrees/worktreeBootstrap';
import { resolveWorktreeStartDirectory } from '@/lib/worktrees/worktreeStartDirectory';
import { getWorktreeSetupWaitEnabled } from '@/lib/openchamberConfig';
import { resolveWorktreeSetupCommands } from '@/lib/sharedTrustConfirmation';
import { guestProject, guestProjectWorktrees } from './workspace';
import { requestGuestPageLeave, type GuestPageLeaveDecision } from './page-dirty';
import { normalizePath } from '@/lib/pathNormalization';
import { isAutoModel } from '@/lib/routing/autoModel';
import { isReviewSession } from '@/lib/sessionReviewMetadata';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import type { WorktreeMetadata } from '@/types/worktree';
import { useConfigStore } from '@/stores/useConfigStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useContextStore } from '@/stores/contextStore';
import { useUIStore } from '@/stores/useUIStore';
import * as sessionActions from '@/sync/session-actions';
import { useSelectionStore } from '@/sync/selection-store';
import { getAllSyncSessions, getDirectoryState } from '@/sync/sync-refs';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { updateExtensionSessionLinks } from '@/sync/extension-session-links';

type TranslateFn = (key: I18nKey, params?: I18nParams) => string;

type StartGuestSessionPlan =
  | { ok: false; reason: 'no-directory' }
  | {
      ok: true;
      directory: string;
      title: string;
      worktree: boolean;
      branchName: string;
      kind: 'pr' | 'standard';
      linked: LinkedGuestIssue;
      text?: string;
    };

export const guestSessionTitle = (request: StartSessionRequest): string => (
  `${request.id} ${request.title}`.trim()
);

export const guestWorktreeBranch = (id: string, kind: 'issue' | 'pull'): string => {
  const slug = id.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
  return `${kind === 'pull' ? 'pr' : 'issue'}-${slug || 'guest'}`;
};

export const planStartGuestSession = (
  request: StartSessionRequest,
  directory: string | null,
  now: number,
): StartGuestSessionPlan => {
  const folder = directory?.trim() ?? '';
  if (!folder) {
    return { ok: false, reason: 'no-directory' };
  }
  const clamped = clampStartSessionRequest(request);
  const kind = clamped.kind === 'pull' ? 'pull' : 'issue';
  const next: Extract<StartGuestSessionPlan, { ok: true }> = {
    ok: true,
    directory: folder,
    title: guestSessionTitle(clamped),
    worktree: Boolean(clamped.worktree),
    branchName: guestWorktreeBranch(clamped.id, kind),
    kind: kind === 'pull' ? 'pr' : 'standard',
    linked: buildLinkedGuestIssue({
      providerId: clamped.providerId,
      identifier: clamped.id,
      title: clamped.title,
      url: clamped.url,
      thread: kind,
      author: clamped.author,
      head: clamped.branches?.head,
      base: clamped.branches?.base,
      data: clamped.data,
      linkedAt: now,
    }),
  };
  if (clamped.text) {
    next.text = clamped.text;
  }
  return next;
};

type CreatedSession = {
  id: string;
  directory: string;
};

export type StartGuestSessionDeps = {
  createSession: (title: string, directory: string) => Promise<CreatedSession | null>;
  createWorktree: (
    directory: string,
    branch: string,
    kind: 'pr' | 'standard',
  ) => Promise<CreatedSession | null>;
  initializeSession: (sessionId: string) => void;
  setLinkedIssue: (sessionId: string, directory: string, issue: LinkedGuestIssue) => Promise<void>;
  sendFirstMessage: (sessionId: string, directory: string, text: string) => Promise<'sent' | 'no-model' | 'failed'>;
  closeSurfaces: () => void;
};

type StartGuestSessionRun =
  | { ok: true; sessionId: string; sent: 'sent' | 'no-model' | 'skipped' | 'failed' }
  | { ok: false; reason: 'create-failed' | 'worktree-failed' };

export const runStartGuestSession = async (
  plan: Extract<StartGuestSessionPlan, { ok: true }>,
  deps: StartGuestSessionDeps,
): Promise<StartGuestSessionRun> => {
  const created = plan.worktree
    ? await deps.createWorktree(plan.directory, plan.branchName, plan.kind)
    : await deps.createSession(plan.title, plan.directory);
  if (!created) {
    return { ok: false, reason: plan.worktree ? 'worktree-failed' : 'create-failed' };
  }
  deps.initializeSession(created.id);
  deps.closeSurfaces();
  await deps.setLinkedIssue(created.id, created.directory, plan.linked);
  if (!plan.text) {
    return { ok: true, sessionId: created.id, sent: 'skipped' };
  }
  const sent = await deps.sendFirstMessage(created.id, created.directory, plan.text);
  return { ok: true, sessionId: created.id, sent };
};

const sendGuestFirstMessage = async (
  sessionId: string,
  directory: string,
  text: string,
  selection = captureDefaultSendSelection(),
): Promise<'sent' | 'no-model' | 'failed'> => {
  if (!selection) return 'no-model';
  try {
    await useSessionUIStore.getState().sendMessage(
      text,
      selection.providerID,
      selection.modelID,
      selection.agentName,
      undefined,
      undefined,
      undefined,
      selection.variant,
      undefined,
      { sessionId, directory },
    );
    return 'sent';
  } catch {
    return 'failed';
  }
};

const captureGuestPromptSelection = (sessionId: string, directory: string) => {
  const selection = useSelectionStore.getState();
  const context = useContextStore.getState();
  const sessions = useSessionUIStore.getState();
  const config = useConfigStore.getState();
  const record = getDirectoryState(directory)?.session.find((session) => session.id === sessionId)
    ?? getAllSyncSessions().find((session) => session.id === sessionId)
    ?? useGlobalSessionsStore.getState().entityById.get(sessionId);
  // external: #6555 a guest prompt to an open subagent keeps its own record and picks, not the parent composer's.
  const composerOwnsSession = !record?.parentID || isReviewSession(record);
  if (sessions.currentSessionId === sessionId && composerOwnsSession && config.currentProviderId && config.currentModelId) {
    return {
      providerID: config.currentProviderId,
      modelID: config.currentModelId,
      agentName: selection.getSessionAgentPick(sessionId) ?? config.currentAgentName ?? undefined,
      variant: config.currentVariantSelection.override === null ? null : config.currentVariant,
    };
  }
  const last = sessions.getLastUserChoice(sessionId);
  const fallback = captureDefaultSendSelection();
  const recordAgent = record?.agent;
  const agentPick = selection.getSessionAgentPick(sessionId);
  const agentSwitched = recordAgent ? selection.followSessionAgent(sessionId, recordAgent) : false;
  const agentName = agentPick
    ?? (agentSwitched ? recordAgent : undefined)
    ?? selection.getSessionAgentSelection(sessionId)
    ?? context.getSessionAgentSelection(sessionId)
    ?? last?.agent
    ?? fallback?.agentName;
  const agentModel = agentName
    ? selection.getAgentModelForSession(sessionId, agentName) ?? context.getAgentModelForSession(sessionId, agentName)
    : null;
  const savedModel = selection.getSessionModelSelection(sessionId) ?? context.getSessionModelSelection(sessionId);
  const modelPick = selection.getSessionModelPick(sessionId);
  const recordModel = record?.model;
  const recordModelKey = recordModel?.providerID && recordModel.id
    ? `${recordModel.providerID}/${recordModel.id}#${recordModel.variant ?? ''}` : null;
  const switched = !modelPick && recordModelKey && selection.isSessionModelSwitched(sessionId, recordModelKey)
    && !(savedModel && isAutoModel(savedModel.providerId, savedModel.modelId));
  if (recordModelKey) selection.markSessionModelFollowed(sessionId, recordModelKey);
  const model = modelPick
    ?? (switched && recordModel ? { providerId: recordModel.providerID, modelId: recordModel.id } : null)
    ?? (agentSwitched ? savedModel : agentModel) ?? savedModel
    ?? (recordModel ? { providerId: recordModel.providerID, modelId: recordModel.id } : null)
    ?? agentModel
    ?? (last?.providerID && last.modelID ? { providerId: last.providerID, modelId: last.modelID } : null)
    ?? (fallback ? { providerId: fallback.providerID, modelId: fallback.modelID } : null);
  if (!model) return null;
  const liveVariant = agentName
    ? selection.getAgentModelVariantForSession(sessionId, agentName, model.providerId, model.modelId)
    : undefined;
  const storedVariant = agentName
    ? context.getAgentModelVariantForSession(sessionId, agentName, model.providerId, model.modelId)
    : undefined;
  const recordVariant = recordModel?.providerID === model.providerId && recordModel.id === model.modelId ? recordModel.variant : undefined;
  const variant = switched && recordVariant !== undefined ? recordVariant : liveVariant !== undefined ? liveVariant : storedVariant !== undefined ? storedVariant
    : recordVariant !== undefined ? recordVariant
    : last?.providerID === model.providerId && last.modelID === model.modelId && last.agent === agentName ? last.variant
    : fallback?.providerID === model.providerId && fallback.modelID === model.modelId ? fallback.variant : undefined;
  return { providerID: model.providerId, modelID: model.modelId, agentName, variant };
};

type GuestActionFailure = {
  ok: false;
  code: HostRequestErrorCode;
  message: string;
};

type LinkGuestPlan =
  | { ok: false; code: HostRequestErrorCode; message: string; toastKey: I18nKey }
  | { ok: true; sessionId: string; directory: string; linked: LinkedGuestIssue };

export const planLinkGuestSession = (
  request: AttachIssueRequest,
  sessionId: string | null,
  directory: string | null,
  now: number,
): LinkGuestPlan => {
  const folder = directory?.trim() ?? '';
  if (!folder) {
    return {
      ok: false,
      code: 'HOST_REJECTED',
      message: 'Open a project first.',
      toastKey: 'contextPanel.plugin.startSession.noProject',
    };
  }
  const id = sessionId?.trim() ?? '';
  if (!id) {
    return {
      ok: false,
      code: 'NO_SESSION',
      message: 'No open session.',
      toastKey: 'contextPanel.plugin.sessionLink.noSession',
    };
  }
  const plan = planStartGuestSession(request, folder, now);
  if (!plan.ok) {
    return {
      ok: false,
      code: 'HOST_REJECTED',
      message: 'Open a project first.',
      toastKey: 'contextPanel.plugin.startSession.noProject',
    };
  }
  return { ok: true, sessionId: id, directory: folder, linked: plan.linked };
};

type GuestLinkExtension = { id: string; storageId?: string };
type GuestLinkContext = {
  extension: GuestLinkExtension;
  sessionId: string | null;
  directory: string | null;
};

const mutateGuestSessionLinks = async (
  context: { extension: GuestLinkExtension; sessionId: string; directory: string; targeted?: boolean },
  mutation: { operation: 'link'; entry: LinkedGuestIssue } | { operation: 'unlink'; url: string },
) => {
  const { sessionId, directory, targeted } = context;
  const { id, storageId } = context.extension;
  if (!storageId) throw new HostRequestError('HOST_UNAVAILABLE', 'Extension installation is unavailable.');
  const scope = targeted
    ? { extension: { id, storageId, frameDirectory: directory } }
    : { extension: { id, storageId }, directory };
  const result = await updateExtensionSessionLinks(sessionId, directory, { ...mutation, ...scope });
  if (result.outcome === 'updated') return;
  if (result.status === 403) throw new HostRequestError('NOT_GRANTED', 'Extension is unavailable.');
  if (result.status === 404) {
    throw new HostRequestError('NOT_FOUND', mutation.operation === 'link'
      ? 'Session is not in this project.'
      : 'No link from this extension matches that URL, or the session is not in this project.');
  }
  throw new HostRequestError('HOST_REJECTED', `Could not ${mutation.operation} that item.`);
};

const linkGuestSession = async (args: GuestLinkContext & {
  request: SessionLinkRequest;
  t: TranslateFn;
}): Promise<void> => {
  const plan = planLinkGuestSession(args.request, args.request.sessionId ?? args.sessionId, args.directory, Date.now());
  if (!plan.ok) {
    toast.error(args.t(plan.toastKey));
    throw new HostRequestError(plan.code, plan.message);
  }
  try {
    await mutateGuestSessionLinks({
      extension: args.extension, sessionId: plan.sessionId, directory: plan.directory, targeted: args.request.sessionId !== undefined,
    }, { operation: 'link', entry: plan.linked });
    toast.success(args.t('contextPanel.plugin.sessionLink.linked'));
  } catch (error) {
    toast.error(args.t('contextPanel.plugin.sessionLink.failed'));
    throw error;
  }
};

const unlinkGuestSession = async (args: GuestLinkContext & { request: SessionUnlinkRequest }): Promise<void> => {
  const sessionId = args.request.sessionId ?? args.sessionId;
  if (!args.directory) throw new HostRequestError('HOST_REJECTED', 'Open a project first.');
  if (!sessionId) throw new HostRequestError('NO_SESSION', 'No open session.');
  await mutateGuestSessionLinks({
    extension: args.extension, sessionId, directory: args.directory, targeted: args.request.sessionId !== undefined,
  }, { operation: 'unlink', url: args.request.url });
};

export const guestSessionLinkEffects = (frame: GuestLinkContext & { t: TranslateFn }) => ({
  sessionLink: (request: SessionLinkRequest) => linkGuestSession({ ...frame, request }),
  sessionUnlink: (request: SessionUnlinkRequest) => unlinkGuestSession({ ...frame, request }),
});

type PromptGuestPlan =
  | { ok: false; code: HostRequestErrorCode; message: string; toastKey: I18nKey }
  | { ok: true; action: 'compose'; text: string }
  | { ok: true; action: 'send'; text: string; sessionId: string; directory: string };

export const planPromptGuestSession = (args: {
  request: PromptRequest;
  sessionId: string | null;
  directory: string | null;
  busy: boolean;
}): PromptGuestPlan => {
  const clamped = clampPromptRequest(args.request);
  const sessionId = args.sessionId?.trim() ?? '';
  if (!sessionId) {
    return {
      ok: false,
      code: 'NO_SESSION',
      message: 'No open session.',
      toastKey: 'contextPanel.plugin.prompt.noSession',
    };
  }
  if (!clamped.send) {
    return { ok: true, action: 'compose', text: clamped.text };
  }
  if (args.busy) {
    return {
      ok: false,
      code: 'SESSION_BUSY',
      message: 'Session is busy.',
      toastKey: 'contextPanel.plugin.prompt.busy',
    };
  }
  const folder = args.directory?.trim() ?? '';
  if (!folder) {
    return {
      ok: false,
      code: 'HOST_REJECTED',
      message: 'Open a project first.',
      toastKey: 'contextPanel.plugin.startSession.noProject',
    };
  }
  return { ok: true, action: 'send', text: clamped.text, sessionId, directory: folder };
};

export const promptGuestSession = async (args: {
  request: PromptRequest;
  sessionId: string | null;
  directory: string | null;
  busy: boolean;
  compose: (text: string, mode: 'replace' | 'append') => void;
  t: TranslateFn;
}): Promise<{ ok: true; result: PromptResult } | GuestActionFailure> => {
  const plan = planPromptGuestSession(args);
  if (!plan.ok) {
    toast.error(args.t(plan.toastKey));
    return { ok: false, code: plan.code, message: plan.message };
  }
  if (plan.action === 'compose') {
    args.compose(plan.text, 'replace');
    return { ok: true, result: { sent: 'skipped' } };
  }
  const sent = await sendGuestFirstMessage(plan.sessionId, plan.directory, plan.text, captureGuestPromptSelection(plan.sessionId, plan.directory));
  if (sent === 'no-model') {
    toast.error(args.t('contextPanel.plugin.prompt.noModel'));
  } else if (sent === 'failed') {
    toast.error(args.t('contextPanel.plugin.prompt.sendFailed'));
  }
  return { ok: true, result: { sent } };
};

export const startGuestSession = async (args: {
  request: StartSessionRequest;
  extension: GuestLinkExtension;
  directory: string | null;
  t: TranslateFn;
  assertAuthorized: () => void;
}): Promise<StartSessionResult | null> => {
  args.assertAuthorized();
  const project = args.request.projectId ? guestProject(args.request.projectId) : args.directory ? resolveProjectRef(args.directory) : null;
  const target = args.request.worktree;
  let directory = args.request.projectId ? project?.path ?? null : args.directory;
  let metadata: WorktreeMetadata | undefined;
  if (target && target !== true && target.kind === 'existing') {
    if (!project) throw new HostRequestError('NO_DIRECTORY', 'Project is not registered.');
    metadata = guestProjectWorktrees(project.path).find((entry) => normalizePath(entry.path) === normalizePath(target.directory));
    if (!metadata) throw new HostRequestError('NOT_FOUND', 'Worktree does not belong to this project or has not loaded yet.');
    if (metadata.worktreeStatus === 'missing' || metadata.worktreeStatus === 'invalid' || metadata.worktreeStatus === 'not-a-repo') throw new HostRequestError('HOST_REJECTED', 'Worktree is unavailable.');
    directory = metadata.path;
  }
  const createNew = target === true || Boolean(target && target.kind === 'new');
  const plan = planStartGuestSession({ ...args.request, worktree: createNew }, directory, Date.now());
  if (!plan.ok) {
    toast.error(args.t('contextPanel.plugin.startSession.noProject'));
    return null;
  }

  const navigation = args.request.navigation ?? 'preserve';
  const sendSelection = captureDefaultSendSelection();
  let cancelled = false;
  const unsubscribe = subscribeRuntimeEndpointChanged(() => { cancelled = true; });
  const assertCurrent = () => {
    if (cancelled) throw new HostRequestError('DISCONNECTED', 'The connected server changed.');
    args.assertAuthorized();
  };
  const isCurrent = () => { try { assertCurrent(); return true; } catch { return false; } };
  let leaveDecision: GuestPageLeaveDecision = { allowed: true, run: (fn) => fn() };
  if (navigation === 'open') {
    try {
      leaveDecision = await requestGuestPageLeave();
      assertCurrent();
    } catch (error) {
      unsubscribe();
      throw error;
    }
    if (!leaveDecision.allowed) {
      unsubscribe();
      throw new HostRequestError('HOST_REJECTED', 'The user chose to stay on the current page with unsaved changes.');
    }
  }
  let failure: 'bootstrap-failed' | 'session-create-failed' = 'session-create-failed';
  let linked = true;
  let createdDirectory = directory ?? '';
  const worktreeResult = (): GuestWorktree | undefined => {
    if (!metadata) return undefined;
    const latest = project ? guestProjectWorktrees(project.path).find((entry) => entry.path === metadata?.path) ?? metadata : metadata;
    return { directory: latest.path, name: latest.name ?? latest.label, branch: latest.branch,
      status: latest.worktreeStatus === 'not-a-repo' ? 'invalid' : latest.worktreeStatus ?? 'ready' };
  };
  const createTargetSession = async (title: string, requestedDirectory: string): Promise<CreatedSession | null> => {
    let directory = requestedDirectory;
    if (metadata && project) {
      failure = 'bootstrap-failed';
      const wait = await getWorktreeSetupWaitEnabled(project);
      assertCurrent();
      if (wait) await waitForWorktreeBootstrap(metadata.path).catch((error) => { if (isCurrent()) throw error; });
      directory = await resolveWorktreeStartDirectory(project, metadata.path, isCurrent);
    }
    assertCurrent();
    failure = 'session-create-failed';
    const session = await sessionActions.createSession(
      title,
      directory,
      undefined,
      undefined,
      sendSelection
        ? {
            model: { providerID: sendSelection.providerID, id: sendSelection.modelID, variant: sendSelection.variant },
            agent: sendSelection.agentName,
          }
        : undefined,
      navigation,
    );
    assertCurrent();
    if (!session) return null;
    createdDirectory = session.directory ?? directory;
    if (metadata) {
      const latest = project ? guestProjectWorktrees(project.path).find((entry) => entry.path === metadata?.path) : undefined;
      metadata = { ...metadata, worktreeStatus: latest?.worktreeStatus ?? metadata.worktreeStatus };
      useSessionUIStore.getState().setWorktreeMetadata(session.id, metadata, createdDirectory);
    }
    return { id: session.id, directory: createdDirectory };
  };
  try {
    const result = await runStartGuestSession(plan, {
      createSession: createTargetSession,
      createWorktree: async (_directory, branch, kind) => {
        if (!project) throw new HostRequestError('NO_DIRECTORY', 'Project is not registered.');
        const custom = target && target !== true && target.kind === 'new' ? target : undefined;
        const name = custom?.name ?? `${branch}-${generateBranchSlug()}`;
        const setupCommands = await resolveWorktreeSetupCommands(project, 'machine', isCurrent);
        assertCurrent();
        metadata = await createWorktreeWithDefaults(project, {
          preferredName: name, mode: 'new', branchName: name, worktreeName: name,
          startRef: custom?.baseBranch, setupCommands, returnAfterDirectoryCreated: true,
        });
        assertCurrent();
        metadata = { ...metadata, kind, createdFromBranch: custom?.baseBranch };
        return createTargetSession(plan.title, metadata.path);
      },
      initializeSession: (sessionId) => {
        assertCurrent();
        useSessionUIStore.getState().initializeNewOpenChamberSession(sessionId, useConfigStore.getState().agents);
      },
      setLinkedIssue: async (sessionId, directory, issue) => {
        assertCurrent();
        await mutateGuestSessionLinks({ extension: args.extension, sessionId, directory }, { operation: 'link', entry: issue })
          .catch(() => { linked = false; });
        assertCurrent();
      },
      sendFirstMessage: (sessionId, directory, text) => {
        assertCurrent();
        return sendGuestFirstMessage(sessionId, directory, text, sendSelection);
      },
      closeSurfaces: () => {
        if (navigation === 'open') {
          leaveDecision.run(() => {
            useUIStore.getState().closeMainSurfaces();
          });
        }
      },
    });

    assertCurrent();
    if (!result.ok) {
      const worktree = worktreeResult();
      if (worktree) return { sessionId: null, sent: 'skipped', directory: worktree.directory, worktree, failure };
      toast.error(args.t('contextPanel.plugin.startSession.failed'));
      return null;
    }
    if (result.sent === 'no-model') toast.error(args.t('contextPanel.plugin.startSession.noModel'));
    else if (result.sent === 'failed') toast.error(args.t('contextPanel.plugin.startSession.sendFailed'));
    else toast.success(args.t('contextPanel.plugin.startSession.created'));
    return { sessionId: result.sessionId, sent: result.sent, directory: createdDirectory, worktree: worktreeResult(), linked };
  } catch (error) {
    assertCurrent();
    const worktree = worktreeResult();
    if (worktree) return { sessionId: null, sent: 'skipped', directory: worktree.directory, worktree, failure };
    throw error;
  } finally {
    unsubscribe();
  }
};
