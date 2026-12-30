import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useInputStore, type InputState } from '@/sync/input-store';
import { afterDelay } from '@/lib/timing/afterDelay';
import { generateUuid } from '@/lib/uuid';
import { openDetachedGuestSurface, type GuestOpenSurfaceResult } from '@/lib/guests/open-surface';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { HostRequestError, resolveHostRequestErrorCode } from '@openchamber/sdk';
import { setComposerFocusForwarder } from '@/components/chat/composer/editor/dom';
import { saveOpenCommentEdits } from '@/components/comments/openCommentEdits';
import { flushDeferredStorage } from '@/stores/utils/safeStorage';
import { isElectronShell } from '@/lib/desktop';
import { setOwnerComposerForwarder } from './ownerComposer';
import { contextWindowRuntimeKey } from './runtime';
import { contextWindowOwnerId } from './role';
import { setSharedFieldsListener } from './storage';
import { contextWindowMessageSchema, openContextWindowChannel, type ContextWindowFollowState, type ContextWindowMessage } from './protocol';
import type { RoutedContextAction } from './routing';
import { useContextWindowStore } from './store';

const OWNER_REPLY_MS = 8000;
const OWNER_START_MS = OWNER_REPLY_MS - 500;
const ATTACH_TIMEOUT_MS = 30_000;

let sendReturned: (() => void) | null = null;
let openInOwner: ((sessionId: string, messageId?: string) => Promise<void>) | null = null;

export const openSessionInOwner = (sessionId: string, messageId?: string): Promise<void> | null => (
  openInOwner ? openInOwner(sessionId, messageId) : null
);

export const returnPanelToOwner = (): void => {
  sendReturned?.();
  window.close();
};

const applyFollowState = (state: ContextWindowFollowState): void => {
  useContextWindowStore.setState({ followedDirectory: state.effectiveDirectory });
  const session = useSessionUIStore.getState();
  if (state.sessionId) {
    if (session.currentSessionId !== state.sessionId) session.setCurrentSession(state.sessionId, state.sessionDirectory);
  } else {
    session.setCurrentSession(null, state.directory);
    const draft = useSessionUIStore.getState().newSessionDraft;
    useSessionUIStore.setState({ newSessionDraft: state.draft ? { ...draft, ...state.draft } : { ...draft, open: false } });
  }
  useInputStore.getState().setComposerAddress(state.composerAddress);
};

const runRoutedAction = (action: RoutedContextAction, args: readonly unknown[]): void => {
  // SAFETY: the owner posts the arguments of a call to this same action (routing.ts), copied by the channel's structured clone.
  const run = useUIStore.getState()[action] as (...values: readonly unknown[]) => void;
  try {
    void Promise.resolve(run(...args)).catch((error) => console.warn(`[context-window] ${action} failed`, error));
  } catch (error) {
    console.warn(`[context-window] ${action} failed`, error);
  }
};

const forwardAttachments = (ownerId: string, channel: BroadcastChannel) => {
  const waiting = new Map<string, (files: AttachedFile[] | null) => void>();
  const addAttachedFile: InputState['addAttachedFile'] = async (file, target, onAttached, options) => {
    const requestId = generateUuid();
    let cancelTimeout = () => {};
    const answer = new Promise<AttachedFile[] | null>((resolve) => {
      waiting.set(requestId, resolve);
      cancelTimeout = afterDelay(ATTACH_TIMEOUT_MS, () => resolve(null));
    });
    try {
      channel.postMessage({ kind: 'attach', ownerId, requestId, file, name: file.name, target: target ?? null, options } satisfies ContextWindowMessage);
    } catch {
      waiting.get(requestId)?.(null);
    }
    const landed = await answer;
    cancelTimeout();
    waiting.delete(requestId);
    if (!landed) return false;
    onAttached?.(landed);
    return true;
  };
  return {
    addAttachedFile,
    settle: (requestId: string, files: AttachedFile[] | null) => waiting.get(requestId)?.(files),
  };
};

type OpenSessionError = { code: string; message: string };

const forwardSessionOpens = (ownerId: string, channel: BroadcastChannel) => {
  const waiting = new Map<string, { started: () => void; finish: (error: OpenSessionError | null) => void }>();
  const unreachable: OpenSessionError = { code: 'HOST_UNAVAILABLE', message: 'The main window did not answer.' };
  const open = async (sessionId: string, messageId?: string): Promise<void> => {
    const requestId = generateUuid();
    let cancelTimeout = () => {};
    const answer = new Promise<OpenSessionError | null>((resolve) => {
      cancelTimeout = afterDelay(OWNER_REPLY_MS, () => resolve(unreachable));
      waiting.set(requestId, { started: cancelTimeout, finish: resolve });
    });
    try {
      channel.postMessage({ kind: 'open-session', ownerId, requestId, expiresAt: Date.now() + OWNER_START_MS, sessionId, messageId } satisfies ContextWindowMessage);
    } catch {
      waiting.get(requestId)?.finish(unreachable);
    }
    const error = await answer;
    cancelTimeout();
    waiting.delete(requestId);
    if (error) throw new HostRequestError(resolveHostRequestErrorCode(error.code), error.message);
  };
  return {
    open,
    started: (requestId: string) => waiting.get(requestId)?.started(),
    settle: (requestId: string, error: OpenSessionError | null) => waiting.get(requestId)?.finish(error),
    ownerLeft: () => { for (const { finish } of waiting.values()) finish(unreachable); },
  };
};

export const startContextWindowPanel = (): (() => void) => {
  const ownerId = contextWindowOwnerId();
  const channel = ownerId ? openContextWindowChannel() : null;
  if (!ownerId || !channel) return () => {};
  const post = (message: ContextWindowMessage) => {
    try {
      channel.postMessage(message);
    } catch (error) {
      console.warn('[context-window] could not reach the main window', error);
    }
  };

  const attachments = forwardAttachments(ownerId, channel);
  const sessionOpens = forwardSessionOpens(ownerId, channel);
  openInOwner = sessionOpens.open;
  const localAddAttachedFile = useInputStore.getState().addAttachedFile;
  useInputStore.setState({ addAttachedFile: attachments.addAttachedFile });
  setOwnerComposerForwarder((write) => post(write.kind === 'text'
    ? { kind: 'pending-text', ownerId, text: write.text }
    : { ...write, ownerId, runtimeKey: contextWindowRuntimeKey() }));

  let cancelClose: (() => void) | null = null;
  const ownerBack = () => {
    cancelClose?.();
    cancelClose = null;
  };

  channel.onmessage = (event: MessageEvent) => {
    const parsed = contextWindowMessageSchema.safeParse(event.data);
    if (!parsed.success || parsed.data.ownerId !== ownerId) return;
    const message = parsed.data;
    switch (message.kind) {
      case 'follow':
        ownerBack();
        applyFollowState(message.state);
        return;
      case 'action':
        runRoutedAction(message.action, message.args);
        return;
      case 'guest-open-surface': {
        if (Date.now() >= message.expiresAt) return;
        void openDetachedGuestSurface(message)
          .catch((): GuestOpenSurfaceResult => ({
            ok: false, code: 'HOST_UNAVAILABLE', message: 'The detached context panel could not open the surface.',
          }))
          .then((result) => {
            post({ kind: 'guest-surface-opened', ownerId, requestId: message.requestId, result });
          });
        return;
      }
      case 'save-comment-edits':
        if (Date.now() >= message.expiresAt) return;
        post({ kind: 'comment-edits-saving', ownerId, requestId: message.requestId });
        void saveOpenCommentEdits(message.target, message.attachments).then(({ saved, refused }) => {
          flushDeferredStorage();
          post({ kind: 'comment-edits-saved', ownerId, requestId: message.requestId, saved, refused });
        });
        return;
      case 'owner-hello':
        ownerBack();
        if (isElectronShell()) sessionOpens.ownerLeft();
        post({ kind: 'panel-hello', ownerId });
        return;
      case 'owner-gone':
        ownerBack();
        sessionOpens.ownerLeft();
        cancelClose = afterDelay(OWNER_REPLY_MS, () => window.close());
        return;
      case 'close':
        window.close();
        return;
      case 'return':
        returnPanelToOwner();
        return;
      case 'attached':
        attachments.settle(message.requestId, message.files);
        return;
      case 'session-opening':
        sessionOpens.started(message.requestId);
        return;
      case 'session-opened':
        sessionOpens.settle(message.requestId, message.error);
        return;
      default:
        return;
    }
  };

  post({ kind: 'panel-hello', ownerId });
  setComposerFocusForwarder(() => {
    if (!document.hasFocus()) return;
    post({ kind: 'focus-composer', ownerId });
    if (!isElectronShell()) window.opener?.focus();
  });
  sendReturned = () => post({ kind: 'panel-returned', ownerId });
  setSharedFieldsListener((fields) => post({ kind: 'prefs', ownerId, fields }));
  const onPageHide = () => post({ kind: 'panel-gone', ownerId });
  window.addEventListener('pagehide', onPageHide);

  return () => {
    sendReturned = null;
    openInOwner = null;
    setComposerFocusForwarder(null);
    setSharedFieldsListener(null);
    ownerBack();
    window.removeEventListener('pagehide', onPageHide);
    useInputStore.setState({ addAttachedFile: localAddAttachedFile });
    setOwnerComposerForwarder(null);
    channel.close();
  };
};
