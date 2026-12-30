import {
  HostRequestError,
  isAppUrlScheme,
  type GuestStorageRequest,
  type GuestStorageResult,
  type GuestStatusControl,
  type GuestWorkspaceQuery,
  type GuestWorkspaceSnapshot,
  type GuestWorkspaceSubscription,
  type GuestProjectIcon,
  type GuestShellsSubscription,
  type GuestShellOutputRequest,
  type GuestShellOutputResult,
  type GuestShellStopResult,
  type GuestKnowledgeListRequest,
  type GuestKnowledgePlanContent,
  type GuestKnowledgePlanRequest,
  type GuestKnowledgeSnapshot,
  type GuestKnowledgeSubscription,
  type GuestWorkflowRunRequest,
  type GuestWorkflowRunsListRequest,
  type GuestWorkflowRunsSnapshot,
  type GuestWorkflowRunsSubscription,
  GUEST_SESSION_AGENT_MAX,
  GUEST_SESSION_MODEL_MAX,
  OPENCHAMBER_SDK_API_VERSION,
  OPENCHAMBER_SDK_CHANNEL,
  type AttachIssueRequest,
  type GuestItem,
  type GuestModelRef,
  type GuestOpenCodePluginOptionsSnapshot,
  type GuestOpenCodePluginOptionsUpdate,
  type GuestPopoverRequest,
  type OpenCodePluginOptionsResult,
  type PromptRequest,
  type PromptResult,
  type SessionLifecycleEvent,
  type SessionLifecyclePhase,
  type SessionLinkRequest,
  type SessionUnlinkRequest,
  type StartSessionRequest,
  type GenerateRequest,
  type GuestConnection,
  type GuestMessage,
  type GuestRequest,
  type GuestServiceRequest,
  type GuestSettings,
  type HostMessage,
  type HostReadyContext,
  type HostRequestErrorCode,
  type HostResultPayload,
  type LateGenerateResult,
  type OpenSessionOptions,
  type OpenSurfaceOptions,
  type ResolveResultPayload,
  type SessionSnapshot,
  type StartSessionResult,
  type ToastRequest,
  type GuestNotifyRequest,
  type GuestTrackerRequest,
} from '@openchamber/sdk';
import { guestTrackerEnvelopeSchema, guestTrackerRequestSchema, guestTrackerResultSchema } from '@openchamber/sdk/schemas';

import type { GuestFileProxyResult, GuestFileRequest } from '@/lib/guests/files';
import type { GuestGenerateProxyResult } from '@/lib/guests/generate';
import type { GuestNotifyProxyResult } from '@/lib/guests/notify';
import type { GuestOpenCommitResult } from '@/lib/guests/open-commit';
import type { GuestOpenSurfaceResult } from '@/lib/guests/open-surface';
import type { GuestOpenWalkthroughResult } from '@/lib/guests/open-walkthrough';
import type { GuestRequestProxyResult } from '@/lib/guests/oauth';
import type { GuestServiceProxyResult } from '@/lib/guests/service';
import type { GuestTrackerProxyResult } from '@/lib/guests/tracker-reads';

import { isContextPanelMode, type ContextPanelMode } from '@/lib/surfaces/modes';
import { parseUrlSafely } from '@/lib/url';

type HostBridgeEffects = {
  workspaceRead: (query: GuestWorkspaceQuery) => GuestWorkspaceSnapshot;
  getProjectIcon: (projectId: string) => Promise<GuestProjectIcon>;
  workspaceSubscribe: (subscription: GuestWorkspaceSubscription) => void;
  workspaceUnsubscribe: (subscriptionId: string) => void;
  shellsSubscribe: (subscription: GuestShellsSubscription) => void;
  shellsUnsubscribe: (subscriptionId: string) => void;
  shellOutput: (request: GuestShellOutputRequest) => Promise<GuestShellOutputResult>;
  shellStop: (request: { shellId: string }) => Promise<GuestShellStopResult>;
  knowledgeList: (request: GuestKnowledgeListRequest) => Promise<GuestKnowledgeSnapshot>;
  knowledgeSubscribe: (subscription: GuestKnowledgeSubscription) => void;
  knowledgeUnsubscribe: (subscriptionId: string) => void;
  knowledgeReadPlan: (request: GuestKnowledgePlanRequest) => Promise<GuestKnowledgePlanContent>;
  knowledgeOpenPlan: (request: GuestKnowledgePlanRequest) => Promise<void>;
  workflowRunsList: (request: GuestWorkflowRunsListRequest) => Promise<GuestWorkflowRunsSnapshot>;
  workflowRunsSubscribe: (subscription: GuestWorkflowRunsSubscription) => void;
  workflowRunsUnsubscribe: (subscriptionId: string) => void;
  workflowRunOpen: (request: GuestWorkflowRunRequest) => Promise<void>;
  microphoneOpen: (sampleRate: number) => Promise<void>;
  microphoneClose: () => void;
  pickModel: (current: GuestModelRef | null) => Promise<GuestModelRef | null>;
  storage: (request: GuestStorageRequest) => Promise<GuestStorageResult>;
  setStatusControls: (controls: GuestStatusControl[]) => void;
  setStatusSummary?: (summary: string | null, scope: number) => void;
  openSession: (sessionId: string, options: OpenSessionOptions) => void | Promise<void>;
  toast: (request: ToastRequest) => void;
  notify: (request: GuestNotifyRequest) => Promise<GuestNotifyProxyResult>;
  openUrl: (url: string) => Promise<boolean>;
  openSurface: (mode: ContextPanelMode, options?: OpenSurfaceOptions) => GuestOpenSurfaceResult | Promise<GuestOpenSurfaceResult>;
  writeClipboard: (text: string) => Promise<boolean>;
  compose: (text: string, mode: 'replace' | 'append') => void;
  attach: (issue: AttachIssueRequest) => void;
  startSession: (request: StartSessionRequest) => Promise<
    | StartSessionResult
    | { ok: false; code: HostRequestErrorCode; message: string }
    | null
  >;
  prompt: (request: PromptRequest) => Promise<
    | { ok: true; result: PromptResult }
    | { ok: false; code: HostRequestErrorCode; message: string }
  >;
  sessionLink: (issue: SessionLinkRequest) => Promise<void>;
  sessionUnlink: (request: SessionUnlinkRequest) => Promise<void>;
  close: () => void;
  oauthStart: () => Promise<boolean>;
  oauthDisconnect: () => Promise<boolean>;
  request: (request: GuestRequest) => Promise<GuestRequestProxyResult>;
  serviceRequest: (request: GuestServiceRequest) => Promise<GuestServiceProxyResult>;
  serviceStatus: () => Promise<
    | { ok: true; result: { status: import('@openchamber/sdk').ServiceStatus } }
    | { ok: false; code: HostRequestErrorCode; message: string }
  >;
  trackerRead: (request: GuestTrackerRequest) => Promise<GuestTrackerProxyResult>;
  file: (request: GuestFileRequest) => Promise<GuestFileProxyResult>;
  generate: (request: GenerateRequest) => Promise<GuestGenerateProxyResult>;
  setBadge: (count: number | null) => void;
  openCommit: (sha: string) => Promise<GuestOpenCommitResult>;
  openWalkthrough: (base: string) => Promise<GuestOpenWalkthroughResult>;
  resize: (height: number) => void;
  answerBlock: (text: string) => Promise<void>;
  resolveResult: (id: string, payload: ResolveResultPayload) => void;
  openPopover?: (request: GuestPopoverRequest) => void;
  closePopover?: (id: string, reason: 'closed' | 'escape' | undefined) => void;
  setPopoverAnchorActive?: (id: string, active: boolean) => void;
  getOpenCodePluginOptions?: () => Promise<
    | { ok: true; result: OpenCodePluginOptionsResult }
    | { ok: false; code: HostRequestErrorCode; message: string }
  >;
  setOpenCodePluginOptions?: (update: GuestOpenCodePluginOptionsUpdate) => Promise<
    | { ok: true; result: OpenCodePluginOptionsResult }
    | { ok: false; code: HostRequestErrorCode; message: string }
  >;
};

const buildReadyMessage = (payload: HostReadyContext): HostMessage => ({
  channel: OPENCHAMBER_SDK_CHANNEL,
  v: OPENCHAMBER_SDK_API_VERSION,
  type: 'ready',
  payload,
});

const buildDirectoryMessage = (directory: string | null): HostMessage => ({
  channel: OPENCHAMBER_SDK_CHANNEL,
  v: OPENCHAMBER_SDK_API_VERSION,
  type: 'directory',
  payload: { directory },
});

export const buildSessionMessage = (session: SessionSnapshot | null): HostMessage => ({
  channel: OPENCHAMBER_SDK_CHANNEL,
  v: OPENCHAMBER_SDK_API_VERSION,
  type: 'session',
  payload: { session },
});

const buildConnectionMessage = (connection: GuestConnection): HostMessage => ({
  channel: OPENCHAMBER_SDK_CHANNEL,
  v: OPENCHAMBER_SDK_API_VERSION,
  type: 'connection',
  payload: { connection },
});

const buildSettingsMessage = (settings: GuestSettings): HostMessage => ({
  channel: OPENCHAMBER_SDK_CHANNEL,
  v: OPENCHAMBER_SDK_API_VERSION,
  type: 'settings',
  payload: { settings },
});

export const buildOpenCodePluginOptionsMessage = (payload: GuestOpenCodePluginOptionsSnapshot): HostMessage => ({
  channel: OPENCHAMBER_SDK_CHANNEL,
  v: OPENCHAMBER_SDK_API_VERSION,
  type: 'opencode-plugin-options',
  payload,
});

export const buildItemMessage = (item: GuestItem | null): HostMessage => ({
  channel: OPENCHAMBER_SDK_CHANNEL,
  v: OPENCHAMBER_SDK_API_VERSION,
  type: 'item',
  payload: { item },
});

export const pushGuestHostState = (post: (message: HostMessage) => void, ready: HostReadyContext, directory: string | null): void => {
  post(buildReadyMessage(ready));
  post(buildDirectoryMessage(directory));
  post(buildSessionMessage(ready.session));
  post(buildConnectionMessage(ready.connection));
  post(buildSettingsMessage(ready.settings));
};

export const buildResolveMessage = (id: string, command: string, args: string): HostMessage => ({
  channel: OPENCHAMBER_SDK_CHANNEL,
  v: OPENCHAMBER_SDK_API_VERSION,
  type: 'resolve',
  id,
  payload: { command, args },
});

export const buildGenerateLateMessage = (result: LateGenerateResult): HostMessage => ({
  channel: OPENCHAMBER_SDK_CHANNEL,
  v: OPENCHAMBER_SDK_API_VERSION,
  type: 'generate-late',
  payload: result,
});

export const buildSessionLifecycleMessage = (event: SessionLifecycleEvent): HostMessage => ({
  channel: OPENCHAMBER_SDK_CHANNEL,
  v: OPENCHAMBER_SDK_API_VERSION,
  type: 'session-lifecycle',
  payload: event,
});

export const guestSessionLifecyclePhase = (
  status: { type?: string } | null | undefined,
): SessionLifecyclePhase | null => {
  if (status?.type === 'busy' || status?.type === 'retry') {
    return 'started';
  }
  if (status?.type === 'idle') {
    return 'completed';
  }
  if (status?.type) {
    return 'failure';
  }
  return null;
};

type GuestSessionSource = {
  id: string;
  title?: string | null;
  busy?: boolean;
  model?: string | null;
  agent?: string | null;
};

export const guestSessionModelId = (
  model: { providerID?: string | null; id?: string | null } | null | undefined,
): string | undefined => {
  const provider = model?.providerID?.trim();
  const id = model?.id?.trim();
  if (!provider || !id) return undefined;
  return `${provider}/${id}`;
};

export const toGuestSessionSnapshot = (
  session: GuestSessionSource | null | undefined,
): SessionSnapshot | null => {
  if (!session?.id) return null;
  const title = session.title?.trim();
  const snapshot: SessionSnapshot = {
    id: session.id,
    title: title || session.id,
    busy: Boolean(session.busy),
  };
  const model = session.model?.trim().slice(0, GUEST_SESSION_MODEL_MAX);
  if (model) snapshot.model = model;
  const agent = session.agent?.trim().slice(0, GUEST_SESSION_AGENT_MAX);
  if (agent) snapshot.agent = agent;
  return snapshot;
};

export const okResult = (id: string, payload?: HostResultPayload): HostMessage => {
  if (payload) {
    return {
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: 'result',
      id,
      ok: true,
      payload,
    };
  }
  return {
    channel: OPENCHAMBER_SDK_CHANNEL,
    v: OPENCHAMBER_SDK_API_VERSION,
    type: 'result',
    id,
    ok: true,
  };
};

export const errorResult = (id: string, error: string, code: HostRequestErrorCode = 'HOST_REJECTED'): HostMessage => ({
  channel: OPENCHAMBER_SDK_CHANNEL,
  v: OPENCHAMBER_SDK_API_VERSION,
  type: 'result',
  id,
  ok: false,
  error,
  code,
});

export const refuseTrackerMessage = (data: unknown): HostMessage | null => {
  const parsed = guestTrackerEnvelopeSchema.safeParse(data);
  return parsed.success ? errorResult(parsed.data.id, 'Invalid tracker request.') : null;
};

const fileResult = (id: string, result: GuestFileProxyResult): HostMessage => (
  result.ok ? okResult(id, result.result) : errorResult(id, result.message, result.code)
);

export const isLinkableUrl = (url: string): boolean => {
  const parsed = parseUrlSafely(url);
  return parsed !== null
    && (parsed.protocol === 'http:' || parsed.protocol === 'https:' || isAppUrlScheme(parsed.protocol.slice(0, -1)));
};
const LINK_URL_ERROR = 'URL must be http, https or an app link.';
export const UNKNOWN_PLACEMENT = 'Placement must be main or side.';

export const answerGuestMessage = async (
  message: GuestMessage,
  effects: HostBridgeEffects,
): Promise<HostMessage | null> => {
  try {
  switch (message.type) {
    case 'workspace-read': return okResult(message.id, effects.workspaceRead(message.payload));
    case 'project-icon': return okResult(message.id, await effects.getProjectIcon(message.payload.projectId));
    case 'workspace-subscribe': effects.workspaceSubscribe(message.payload); return okResult(message.id);
    case 'workspace-unsubscribe': effects.workspaceUnsubscribe(message.payload.subscriptionId); return okResult(message.id);
    case 'shells-subscribe': effects.shellsSubscribe(message.payload); return okResult(message.id);
    case 'shells-unsubscribe': effects.shellsUnsubscribe(message.payload.subscriptionId); return okResult(message.id);
    case 'shell-output': return okResult(message.id, await effects.shellOutput(message.payload));
    case 'shell-stop': return okResult(message.id, await effects.shellStop(message.payload));
    case 'knowledge-list': return okResult(message.id, await effects.knowledgeList(message.payload));
    case 'knowledge-subscribe': effects.knowledgeSubscribe(message.payload); return okResult(message.id);
    case 'knowledge-unsubscribe': effects.knowledgeUnsubscribe(message.payload.subscriptionId); return okResult(message.id);
    case 'knowledge-read-plan': return okResult(message.id, await effects.knowledgeReadPlan(message.payload));
    case 'knowledge-open-plan': await effects.knowledgeOpenPlan(message.payload); return okResult(message.id);
    case 'workflow-runs-list': return okResult(message.id, await effects.workflowRunsList(message.payload));
    case 'workflow-runs-subscribe': effects.workflowRunsSubscribe(message.payload); return okResult(message.id);
    case 'workflow-runs-unsubscribe': effects.workflowRunsUnsubscribe(message.payload.subscriptionId); return okResult(message.id);
    case 'workflow-run-open': await effects.workflowRunOpen(message.payload); return okResult(message.id);
    case 'microphone-open': await effects.microphoneOpen(message.payload.sampleRate); return okResult(message.id, { opened: true });
    case 'microphone-close': effects.microphoneClose(); return okResult(message.id);
    case 'pick-model': return okResult(message.id, { model: await effects.pickModel(message.payload.current ?? null) });
    case 'storage': return okResult(message.id, await effects.storage(message.payload));
    case 'status-controls': effects.setStatusControls(message.payload.controls); return okResult(message.id);
    case 'status-summary':
      if (!effects.setStatusSummary) return errorResult(message.id, 'This host does not support status summaries.', 'UNSUPPORTED');
      effects.setStatusSummary(message.payload.summary, message.payload.scope);
      return okResult(message.id);
    case 'open-session': {
      const { sessionId, messageId, placement } = message.payload;
      if (placement === null) return errorResult(message.id, UNKNOWN_PLACEMENT);
      await effects.openSession(sessionId, { messageId, placement });
      return okResult(message.id);
    }
    case 'hello':
    case 'action-result':
    case 'file-snapshot-result':
    case 'file-change':
    case 'file-save':
    case 'file-unsupported':
    case 'page-dirty':
    case 'generate-late-listen':
      return null;
    case 'toast':
      effects.toast(message.payload);
      return okResult(message.id);
    case 'notify': {
      const outcome = await effects.notify(message.payload);
      return outcome.ok
        ? okResult(message.id, outcome.result)
        : errorResult(message.id, outcome.message, outcome.code);
    }
    case 'open-url': {
      if (!isLinkableUrl(message.payload.url)) {
        return errorResult(message.id, 'URL must be http, https or use a scheme from contributes.urlSchemes.');
      }
      const opened = await effects.openUrl(message.payload.url);
      return opened ? okResult(message.id) : errorResult(message.id, 'Could not open URL.');
    }
    case 'block-answer':
      return effects.answerBlock(message.payload.text).then(
        () => okResult(message.id),
        (error: Error) => errorResult(message.id, error.message, 'HOST_REJECTED'),
      );
    case 'open-surface': {
      const { surfaceId, options } = message.payload;
      if (!isContextPanelMode(surfaceId)) {
        return errorResult(message.id, 'Unknown surface.');
      }
      if (options === null) {
        return errorResult(message.id, 'Expected a Project Knowledge tab or an extension item.');
      }
      if (options?.tab !== undefined && surfaceId !== 'notes') {
        return errorResult(message.id, 'A tab can only be selected in Project Knowledge.');
      }
      const opened = await effects.openSurface(surfaceId, options);
      return opened.ok ? okResult(message.id) : errorResult(message.id, opened.message, opened.code);
    }
    case 'clipboard-write': {
      const copied = await effects.writeClipboard(message.payload.text);
      return copied ? okResult(message.id) : errorResult(message.id, 'Could not write clipboard.');
    }
    case 'compose':
      effects.compose(message.payload.text, message.payload.mode ?? 'append');
      return okResult(message.id);
    case 'attach': {
      if (!isLinkableUrl(message.payload.url)) {
        return errorResult(message.id, LINK_URL_ERROR);
      }
      effects.attach(message.payload);
      return okResult(message.id);
    }
    case 'start-session': {
      if (!isLinkableUrl(message.payload.url)) {
        return errorResult(message.id, LINK_URL_ERROR);
      }
      const started = await effects.startSession(message.payload);
      if (!started) {
        return errorResult(message.id, 'Could not start that session.');
      }
      if ('sessionId' in started) {
        return okResult(message.id, started);
      }
      return errorResult(message.id, started.message, started.code);
    }
    case 'prompt': {
      const prompted = await effects.prompt(message.payload);
      if (!prompted.ok) {
        return errorResult(message.id, prompted.message, prompted.code);
      }
      return okResult(message.id, prompted.result);
    }
    case 'session-link': {
      if (!isLinkableUrl(message.payload.url)) {
        return errorResult(message.id, LINK_URL_ERROR);
      }
      await effects.sessionLink(message.payload);
      return okResult(message.id);
    }
    case 'session-unlink': {
      if (!isLinkableUrl(message.payload.url)) {
        return errorResult(message.id, LINK_URL_ERROR);
      }
      await effects.sessionUnlink(message.payload);
      return okResult(message.id);
    }
    case 'close':
      effects.close();
      return okResult(message.id);
    case 'oauth-start': {
      const started = await effects.oauthStart();
      return started ? okResult(message.id) : errorResult(message.id, 'Could not start OAuth.');
    }
    case 'oauth-disconnect': {
      const disconnected = await effects.oauthDisconnect();
      return disconnected ? okResult(message.id) : errorResult(message.id, 'Could not disconnect.');
    }
    case 'request': {
      const result = await effects.request(message.payload);
      if (!result.ok) {
        return errorResult(message.id, result.message, result.code);
      }
      return okResult(message.id, result.result);
    }
    case 'service-request': {
      const result = await effects.serviceRequest(message.payload);
      if (!result.ok) {
        return errorResult(message.id, result.message, result.code);
      }
      return okResult(message.id, result.result);
    }
    case 'service-status': {
      const result = await effects.serviceStatus();
      if (!result.ok) {
        return errorResult(message.id, result.message, result.code);
      }
      return okResult(message.id, result.result);
    }
    case 'tracker': {
      const request = guestTrackerRequestSchema.safeParse(message.payload);
      if (!request.success) return errorResult(message.id, 'Invalid tracker request.');
      const result = await effects.trackerRead(request.data);
      if (!result.ok) return errorResult(message.id, result.message, result.code);
      const parsed = guestTrackerResultSchema.safeParse(result.result);
      if (!parsed.success || parsed.data.op !== request.data.op) return errorResult(message.id, 'Host returned invalid tracker data.');
      return okResult(message.id, parsed.data);
    }
    case 'file-read':
      return fileResult(message.id, await effects.file({ op: 'read', path: message.payload.path }));
    case 'file-write':
      return fileResult(message.id, await effects.file({ op: 'write', path: message.payload.path, content: message.payload.content }));
    case 'file-list':
      return fileResult(message.id, await effects.file({ op: 'list', path: message.payload.path }));
    case 'file-stat':
      return fileResult(message.id, await effects.file({ op: 'stat', path: message.payload.path }));
    case 'generate': {
      const result = await effects.generate(message.payload);
      if (!result.ok) {
        return errorResult(message.id, result.message, result.code);
      }
      return okResult(message.id, result.result);
    }
    case 'badge':
      effects.setBadge(message.payload.count);
      return okResult(message.id);
    case 'open-commit': {
      const opened = await effects.openCommit(message.payload.sha);
      return opened.ok ? okResult(message.id) : errorResult(message.id, opened.message, opened.code);
    }
    case 'open-walkthrough': {
      const opened = await effects.openWalkthrough(message.payload.base);
      return opened.ok ? okResult(message.id) : errorResult(message.id, opened.message, opened.code);
    }
    case 'resize':
      effects.resize(message.payload.height);
      return okResult(message.id);
    case 'resolve-result':
      effects.resolveResult(message.id, message.payload);
      return null;
    case 'popover-open':
      if (!effects.openPopover) return errorResult(message.id, 'This host does not support popovers.', 'UNSUPPORTED');
      effects.openPopover(message.payload);
      return okResult(message.id);
    case 'popover-close':
      if (!effects.closePopover) return errorResult(message.id, 'This host does not support popovers.', 'UNSUPPORTED');
      effects.closePopover(message.payload.id, message.payload.reason);
      return okResult(message.id);
    case 'popover-anchor':
      if (!effects.setPopoverAnchorActive) return errorResult(message.id, 'This host does not support popovers.', 'UNSUPPORTED');
      effects.setPopoverAnchorActive(message.payload.id, message.payload.active);
      return okResult(message.id);
    case 'opencode-plugin-options-get': {
      if (!effects.getOpenCodePluginOptions) {
        return errorResult(message.id, 'This host does not support OpenCode plugin options.', 'UNSUPPORTED');
      }
      const result = await effects.getOpenCodePluginOptions();
      return result.ok ? okResult(message.id, result.result) : errorResult(message.id, result.message, result.code);
    }
    case 'opencode-plugin-options-set': {
      if (!effects.setOpenCodePluginOptions) {
        return errorResult(message.id, 'This host does not support OpenCode plugin options.', 'UNSUPPORTED');
      }
      const result = await effects.setOpenCodePluginOptions(message.payload);
      return result.ok ? okResult(message.id, result.result) : errorResult(message.id, result.message, result.code);
    }
  }
  } catch (error) {
    if (!('id' in message)) return null;
    return errorResult(message.id, error instanceof HostRequestError ? error.message : 'Extension operation failed.', error instanceof HostRequestError ? error.code : 'HOST_REJECTED');
  }
};
