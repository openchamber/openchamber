import { projectSidebarExtension } from '@/stores/ui/sidebarExtension';
import { z } from 'zod';
import { HostRequestError } from '@openchamber/sdk';
import { openGuestSession } from '@/lib/guests/workspace';
import { flushDeferredStorage, getSafeSessionStorage, getSafeStorage } from '@/stores/utils/safeStorage';
import { useUIStore } from '@/stores/useUIStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useInputStore } from '@/sync/input-store';
import { resolveEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { focusDesktopWindow, invokeDesktop, isElectronShell } from '@/lib/desktop';
import { focusChatInput } from '@/components/chat/composer/editor/dom';
import { addReceivedPageToChat } from '@/components/chat/sharePages/received/addReceivedPageToChat';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import type { GuestOpenSurfaceResult } from '@/lib/guests/open-surface';
import { afterDelay } from '@/lib/timing/afterDelay';
import { generateUuid } from '@/lib/uuid';
import { buildContextWindowUrl, isContextWindow, isContextWindowUrl, isWindowId } from './role';
import { carryShownSurfaces, closeEveryZone, explicitPanelWindowPlacement, latestPanelOwner, panelWindowPlacement, withPanelEntry, withoutPanelEntry } from './layoutState';
import { withoutForeignComparisons } from '@/stores/ui/contextPanelState';
import type { UIStore } from '@/stores/ui/types';
import { readContextWindowRecord, writeContextWindowRecord } from './storage';
import { setContextActionForwarder, type RoutedContextAction } from './routing';
import { contextWindowMessageSchema, openContextWindowChannel, type ContextWindowFollowState, type ContextWindowMessage, type GuestSurfaceDestination } from './protocol';
import { useContextWindowStore } from './store';
import { setPanelCommentSaver } from './panelCommentEdits';
import type { SavedCommentEdits } from '@/components/comments/openCommentEdits';
import type { ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import type { InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';
import { contextWindowRuntimeArgs, contextWindowRuntimeKey } from './runtime';

const WINDOW_ID_KEY = 'openchamber.window-id';
const DETACHED_KEY = 'openchamber.context-window.detached';
const PANEL_REPLY_MS = 8000;
const COMMENT_EDITS_ANSWER_MS = 2000;
const COMMENT_EDITS_START_MS = COMMENT_EDITS_ANSWER_MS - 500;
const COMMENT_EDITS_SAVE_MS = 35_000;
const PANEL_START_MS = 45_000;
const PANEL_CLOSED_CHECK_MS = 300;
const WEB_WINDOW_FEATURES = 'popup=yes,width=1280,height=860';

const QUIET_ACTIONS = new Set<RoutedContextAction>([
  'openAgentBrowserTab',
  'setContextPanelTabTargetPath',
  'moveContextFilePaths',
  'closeContextPanelTab',
  'closeContextFile',
  'closeContextPanelTabs',
  'closeContextPanel',
  'closeContextZone',
  'setPanelsRememberedPerFolder',
  'setPendingDiffFile',
  'setPendingTurnDiffFile',
  'setPendingFileNavigation',
  'setPendingFileFocusPath',
]);

const quietOptionsSchema = z.object({ reveal: z.literal(false) });

const closedEventSchema = z.object({ detail: z.object({ ownerId: z.string() }) });

const restoreOwnersSchema = z.array(z.string()).catch([]);

const GUEST_PANEL_UNAVAILABLE = {
  ok: false, code: 'HOST_UNAVAILABLE', message: 'Could not reach the detached context panel.',
} satisfies GuestOpenSurfaceResult;

type Owner = {
  id: string;
  instance: string;
  channel: BroadcastChannel;
  panel: Window | null;
  ready: boolean;
  queued: ContextWindowMessage[];
  guestOpenReplies: Map<string, (result: GuestOpenSurfaceResult) => void>;
  commentEditReplies: Map<string, { started: () => void; finish: (result: SavedCommentEdits | null) => void }>;
  lastFollow: string;
  cancelWait: (() => void) | null;
  returnRequested: boolean;
};

let owner: Owner | null = null;
let restoreRequest: Promise<string[]> | null = null;

const readWindowId = (): string => {
  const storage = getSafeSessionStorage();
  const stored = storage.getItem(WINDOW_ID_KEY);
  if (isWindowId(stored)) return stored;
  const id = generateUuid();
  storage.setItem(WINDOW_ID_KEY, id);
  return id;
};

const setDetached = (detached: boolean): void => {
  const storage = getSafeSessionStorage();
  if (detached) storage.setItem(DETACHED_KEY, '1');
  else storage.removeItem(DETACHED_KEY);
  useContextWindowStore.setState({ detached });
};

const post = (message: ContextWindowMessage): boolean => {
  if (!owner) return false;
  try {
    owner.channel.postMessage(message);
    return true;
  } catch (error) {
    console.warn('[context-window] could not reach the panel window', error);
    return false;
  }
};

const postWhenReady = (message: ContextWindowMessage): boolean => {
  if (!owner) return false;
  if (owner.ready) return post(message);
  owner.queued.push(message);
  return true;
};

const readFollowState = (): ContextWindowFollowState => {
  const session = useSessionUIStore.getState();
  const draft = session.newSessionDraft;
  return {
    effectiveDirectory: resolveEffectiveDirectory() ?? null,
    directory: useDirectoryStore.getState().currentDirectory || null,
    sessionId: session.currentSessionId,
    sessionDirectory: session.currentSessionDirectory,
    draft: draft.open
      ? {
          draftId: draft.draftId,
          open: true,
          target: draft.target,
          selectedProjectId: draft.selectedProjectId ?? null,
          directoryOverride: draft.directoryOverride,
          bootstrapPendingDirectory: draft.bootstrapPendingDirectory ?? null,
          preparedChatDirectory: draft.preparedChatDirectory ?? null,
          parentID: draft.parentID,
        }
      : null,
    composerAddress: useInputStore.getState().composerAddress,
  };
};

const sendFollowState = (force = false): void => {
  if (!owner?.ready || !useContextWindowStore.getState().detached) return;
  const state = readFollowState();
  const serialized = JSON.stringify(state);
  if (!force && serialized === owner.lastFollow) return;
  if (post({ kind: 'follow', ownerId: owner.id, state })) owner.lastFollow = serialized;
};

const revealPanelWindow = (): void => {
  if (!owner || !isElectronShell()) return;
  void invokeDesktop('desktop_reveal_context_window', { ownerId: owner.id }).catch(() => {});
};

const isQuietCall = (action: RoutedContextAction, args: readonly unknown[]): boolean => (
  QUIET_ACTIONS.has(action)
  || ((action === 'openContextPanelTab' || action === 'openContextBrowser') && quietOptionsSchema.safeParse(args[2]).success)
);

const forward = (action: RoutedContextAction, args: readonly unknown[]): boolean => {
  if (!owner || !useContextWindowStore.getState().detached) return false;
  if (!postWhenReady({ kind: 'action', ownerId: owner.id, action, args: [...args] })) return false;
  if (!isQuietCall(action, args)) revealPanelWindow();
  return true;
};

export const openGuestSurfaceInContextWindow = (
  directory: string, destination: GuestSurfaceDestination,
): Promise<GuestOpenSurfaceResult> => {
  const current = owner;
  if (!current || !useContextWindowStore.getState().detached || current.returnRequested) {
    return Promise.resolve(GUEST_PANEL_UNAVAILABLE);
  }
  const requestId = generateUuid();
  return new Promise((resolve) => {
    const finish = (result: GuestOpenSurfaceResult) => {
      cancelTimeout();
      current.guestOpenReplies.delete(requestId);
      resolve(result);
    };
    const cancelTimeout = afterDelay(PANEL_REPLY_MS, () => {
      current.queued = current.queued.filter((message) => message.kind !== 'guest-open-surface' || message.requestId !== requestId);
      finish(GUEST_PANEL_UNAVAILABLE);
    });
    current.guestOpenReplies.set(requestId, finish);
    sendFollowState();
    if (!postWhenReady({
      kind: 'guest-open-surface', ownerId: current.id, requestId, directory, runtimeKey: contextWindowRuntimeKey(),
      expiresAt: Date.now() + PANEL_REPLY_MS, destination,
    })) finish(GUEST_PANEL_UNAVAILABLE);
  });
};

const savePanelCommentEdits = (target: InlineCommentDraftTarget, attachments: ChatDraftIdentity | null): Promise<SavedCommentEdits | null> | null => {
  const current = owner;
  if (!current?.ready || current.panel?.closed || !useContextWindowStore.getState().detached) return null;
  const requestId = generateUuid();
  return new Promise((resolve) => {
    const finish = (result: SavedCommentEdits | null) => {
      cancelTimeout();
      current.commentEditReplies.delete(requestId);
      resolve(result);
    };
    let cancelTimeout = afterDelay(COMMENT_EDITS_ANSWER_MS, () => finish(null));
    const started = () => {
      cancelTimeout();
      cancelTimeout = afterDelay(COMMENT_EDITS_SAVE_MS, () => finish({ saved: [], refused: { reason: 'image', file: '' } }));
    };
    current.commentEditReplies.set(requestId, { started, finish });
    const expiresAt = Date.now() + COMMENT_EDITS_START_MS;
    if (!post({ kind: 'save-comment-edits', ownerId: current.id, requestId, expiresAt, target, attachments })) finish(null);
  });
};

const failGuestOpens = (current: Owner): void => {
  for (const finish of current.guestOpenReplies.values()) finish(GUEST_PANEL_UNAVAILABLE);
  current.queued = current.queued.filter((message) => message.kind !== 'guest-open-surface');
};

const stopWaiting = (): void => {
  owner?.cancelWait?.();
  if (owner) owner.cancelWait = null;
};

const waitForPanel = (ms: number): void => {
  if (!owner) return;
  stopWaiting();
  owner.cancelWait = afterDelay(ms, () => returnContextPanel());
};

const panelReady = (): void => {
  if (!owner) return;
  stopWaiting();
  owner.ready = true;
  if (owner.returnRequested) {
    requestReturn(owner);
    return;
  }
  sendFollowState(true);
  const queued = owner.queued.splice(0);
  for (const message of queued) {
    if (!post(message) && message.kind === 'guest-open-surface') {
      owner.guestOpenReplies.get(message.requestId)?.(GUEST_PANEL_UNAVAILABLE);
    }
  }
};

const openPanelWindow = async (id: string): Promise<'opened' | 'blocked' | 'failed'> => {
  if (isElectronShell()) {
    try {
      await invokeDesktop('desktop_open_context_window', { ownerId: id, ...contextWindowRuntimeArgs() });
      return 'opened';
    } catch (error) {
      console.warn('[context-window] could not open the panel window', error);
      return 'failed';
    }
  }
  const panel = window.open(buildContextWindowUrl(window.location.href, id), `openchamber-context-${id}`, WEB_WINDOW_FEATURES);
  if (!panel) return 'blocked';
  if (owner) owner.panel = panel;
  return 'opened';
};

export const detachContextPanel = async (options: { restoreFrom?: ReadonlySet<string> } = {}): Promise<'opened' | 'blocked' | 'failed' | 'unavailable'> => {
  if (!owner) return 'unavailable';
  if (useContextWindowStore.getState().detached) {
    revealPanelWindow();
    return 'opened';
  }
  const storage = getSafeStorage();
  const ui = useUIStore.getState();
  const currentOwner = owner;
  const record = readContextWindowRecord(storage);
  const restoredOwner = options.restoreFrom ? latestPanelOwner(record, options.restoreFrom) : null;
  const restored = restoredOwner ? record.panels[restoredOwner] : undefined;
  const windowPlacement = panelWindowPlacement(record.placement);
  const placement = restored?.placement ?? explicitPanelWindowPlacement(windowPlacement, record.placement);
  const byDirectory = restored
    ? withoutForeignComparisons(restored.byDirectory)
    : carryShownSurfaces(projectSidebarExtension(ui), ui.contextSurfaceZones, windowPlacement);
  const entry = { byDirectory, placement, touchedAt: Date.now() };
  writeContextWindowRecord(storage, withPanelEntry(record, currentOwner.id, entry));
  flushDeferredStorage();

  currentOwner.ready = false;
  useContextWindowStore.setState({ detaching: true });
  try {
    const result = await openPanelWindow(currentOwner.id);
    const latestRecord = readContextWindowRecord(storage);
    if (result !== 'opened') {
      const previous = record.panels[currentOwner.id];
      writeContextWindowRecord(storage, previous
        ? withPanelEntry(latestRecord, currentOwner.id, previous)
        : withoutPanelEntry(latestRecord, currentOwner.id));
      return result;
    }
    if (restoredOwner && restoredOwner !== currentOwner.id) {
      writeContextWindowRecord(storage, withoutPanelEntry(latestRecord, restoredOwner));
    }
    const latest = useUIStore.getState();
    useUIStore.setState({
      sidebarExtension: null,
      contextPanelByDirectory: closeEveryZone(projectSidebarExtension(latest)),
    });
    setDetached(true);
    currentOwner.lastFollow = '';
    waitForPanel(PANEL_START_MS);
    return 'opened';
  } finally {
    useContextWindowStore.setState({ detaching: false });
  }
};

const readHref = (target: Window): string | null => {
  try {
    return target.location.href;
  } catch {
    return null;
  }
};

const findWebPanelWindow = (current: Owner): Window | null => {
  if (current.panel && !current.panel.closed) return current.panel;
  const found = window.open('', `openchamber-context-${current.id}`);
  if (!found) return null;
  const href = readHref(found);
  if (href === 'about:blank') found.close();
  if (!href || !isContextWindowUrl(href, current.id, window.location.origin)) return null;
  current.panel = found;
  return found;
};

export const showContextPanelWindow = (): void => {
  if (!owner || !useContextWindowStore.getState().detached) return;
  if (isElectronShell()) {
    void invokeDesktop('desktop_open_context_window', { ownerId: owner.id, ...contextWindowRuntimeArgs() }).catch(() => {});
    return;
  }
  const panel = findWebPanelWindow(owner);
  if (panel) panel.focus();
  else returnContextPanel();
};

function returnAndClose(): void {
  if (!owner) return;
  const id = owner.id;
  returnContextPanel();
  post({ kind: 'close', ownerId: id });
}

function requestReturn(current: Owner): void {
  current.returnRequested = true;
  if (!current.ready || !post({ kind: 'return', ownerId: current.id })) {
    returnAndClose();
    return;
  }
  stopWaiting();
  current.cancelWait = afterDelay(PANEL_REPLY_MS, returnAndClose);
}

export const bringContextPanelBack = (): void => {
  if (owner && useContextWindowStore.getState().detached) requestReturn(owner);
};

const runQueuedHere = (queued: readonly ContextWindowMessage[]): void => {
  for (const message of queued) {
    if (message.kind !== 'action') continue;
    // SAFETY: queued by `forward` from a call to this same action, with its own arguments.
    const run = useUIStore.getState()[message.action] as (...values: readonly unknown[]) => void;
    run(...message.args);
  }
};

const returnContextPanel = (): void => {
  if (!owner || !useContextWindowStore.getState().detached) return;
  stopWaiting();
  owner.returnRequested = false;
  setDetached(false);
  failGuestOpens(owner);
  if (owner.panel && !owner.panel.closed) owner.panel.close();
  owner.panel = null;
  owner.ready = false;
  const queued = owner.queued.splice(0);
  const storage = getSafeStorage();
  const record = readContextWindowRecord(storage);
  const entry = record.panels[owner.id];
  writeContextWindowRecord(storage, withoutPanelEntry(record, owner.id));
  if (entry) {
    useUIStore.setState({
      contextPanelByDirectory: carryShownSurfaces(entry.byDirectory, panelWindowPlacement(entry.placement), useUIStore.getState().contextSurfaceZones),
    });
  }
  runQueuedHere(queued);
};

const attachForPanel = async (message: Extract<ContextWindowMessage, { kind: 'attach' }>): Promise<void> => {
  const file = message.file instanceof File ? message.file : new File([message.file], message.name, { type: message.file.type });
  let landed: Extract<ContextWindowMessage, { kind: 'attached' }> = { kind: 'attached', ownerId: message.ownerId, requestId: message.requestId, files: null };
  try {
    await useInputStore.getState().addAttachedFile(file, message.target, (files) => {
      landed = { ...landed, files: [...files] };
    }, message.options);
  } catch {
    landed = { ...landed, files: null };
  }
  if (!post(landed)) post({ ...landed, files: null });
};

const openSessionForPanel = async (message: Extract<ContextWindowMessage, { kind: 'open-session' }>, detached: boolean): Promise<void> => {
  let error: { code: string; message: string } | null = null;
  try {
    if (!detached) throw new HostRequestError('HOST_UNAVAILABLE', 'The context panel is not in its own window.');
    await openGuestSession(message.sessionId, message.messageId);
  } catch (cause) {
    error = cause instanceof HostRequestError
      ? { code: cause.code, message: cause.message }
      : { code: 'HOST_REJECTED', message: cause instanceof Error ? cause.message : 'Could not open the session.' };
  }
  post({ kind: 'session-opened', ownerId: message.ownerId, requestId: message.requestId, error });
};

const focusComposerForPanel = (): void => {
  focusChatInput();
  if (isElectronShell()) void focusDesktopWindow();
};

const onPanelGone = (current: Owner): void => {
  current.ready = false;
  for (const { finish } of [...current.commentEditReplies.values()]) finish(null);
  waitForPanel(PANEL_REPLY_MS);
  afterDelay(PANEL_CLOSED_CHECK_MS, () => {
    if (current.panel?.closed) returnContextPanel();
  });
};

const onMessage = (event: MessageEvent): void => {
  const parsed = contextWindowMessageSchema.safeParse(event.data);
  if (!owner || !parsed.success || parsed.data.ownerId !== owner.id) return;
  const message = parsed.data;
  const detached = useContextWindowStore.getState().detached;
  switch (message.kind) {
    case 'panel-hello':
      if (detached) panelReady();
      else post({ kind: 'close', ownerId: owner.id });
      return;
    case 'panel-returned':
      returnContextPanel();
      return;
    case 'panel-gone':
      if (detached) onPanelGone(owner);
      return;
    case 'owner-hello':
      if (message.instance !== owner.instance) post({ kind: 'owner-taken', ownerId: owner.id, instance: message.instance });
      return;
    case 'owner-taken':
      if (message.instance !== owner.instance) return;
      owner.id = generateUuid();
      getSafeSessionStorage().setItem(WINDOW_ID_KEY, owner.id);
      stopWaiting();
      failGuestOpens(owner);
      setDetached(false);
      return;
    case 'guest-surface-opened':
      if (detached && owner.guestOpenReplies.has(message.requestId)) {
        if (message.result.ok) revealPanelWindow();
        owner.guestOpenReplies.get(message.requestId)?.(message.result);
      }
      return;
    case 'comment-edits-saving':
      owner.commentEditReplies.get(message.requestId)?.started();
      return;
    case 'comment-edits-saved':
      owner.commentEditReplies.get(message.requestId)?.finish({ saved: message.saved, refused: message.refused });
      return;
    case 'attach':
      if (detached) void attachForPanel(message);
      return;
    case 'open-session':
      void openSessionForPanel(message, detached);
      return;
    case 'focus-composer':
      if (detached) focusComposerForPanel();
      return;
    case 'pending-text':
      if (detached) useInputStore.getState().setPendingInputText(message.text, 'append');
      return;
    case 'ask-about-page': {
      if (!detached || message.runtimeKey !== contextWindowRuntimeKey()) return;
      const { currentSessionId, newSessionDraft } = useSessionUIStore.getState();
      if (message.sessionId !== currentSessionId || message.draftId !== (newSessionDraft.open ? newSessionDraft.draftId : null)) return;
      addReceivedPageToChat(message.page);
      return;
    }
    case 'prefs': {
      if (!detached) return;
      // SAFETY: the panel window's ui-store storage sends fields it persisted from the same UIStore shape (storage.ts).
      useUIStore.setState(message.fields as Partial<UIStore>);
      return;
    }
    default:
      return;
  }
};

export const startContextWindowOwner = (): (() => void) => {
  if (owner || isContextWindow()) return () => {};
  const channel = openContextWindowChannel();
  if (!channel) return () => {};
  const current: Owner = {
    id: readWindowId(),
    instance: generateUuid(),
    channel,
    panel: null,
    ready: false,
    queued: [],
    guestOpenReplies: new Map(),
    commentEditReplies: new Map(),
    lastFollow: '',
    cancelWait: null,
    returnRequested: false,
  };
  owner = current;
  channel.onmessage = onMessage;
  setContextActionForwarder(forward);
  setPanelCommentSaver(savePanelCommentEdits);

  if (getSafeSessionStorage().getItem(DETACHED_KEY) === '1') {
    useContextWindowStore.setState({ detached: true });
    waitForPanel(PANEL_REPLY_MS);
  }
  post({ kind: 'owner-hello', ownerId: current.id, instance: current.instance });

  const unsubscribers = [
    useSessionUIStore.subscribe(() => sendFollowState()),
    useDirectoryStore.subscribe(() => sendFollowState()),
    useInputStore.subscribe((state, previous) => {
      if (state.composerAddress !== previous.composerAddress) sendFollowState();
    }),
    subscribeRuntimeEndpointChanged(() => {
      failGuestOpens(current);
      if (useContextWindowStore.getState().detached) post({ kind: 'close', ownerId: current.id });
    }),
  ];

  const onPageHide = () => {
    if (!isElectronShell()) post({ kind: 'owner-gone', ownerId: current.id });
  };
  const onDesktopClosed = (event: Event) => {
    const parsed = closedEventSchema.safeParse(event);
    if (parsed.success && parsed.data.detail.ownerId === current.id) returnContextPanel();
  };
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('openchamber:context-window-closed', onDesktopClosed);

  if (isElectronShell() && !useContextWindowStore.getState().detached) {
    restoreRequest ??= invokeDesktop('desktop_take_context_window_restore')
      .then((owners) => restoreOwnersSchema.parse(owners), () => []);
    void restoreRequest.then((owners) => {
      if (owners.length > 0 && owner === current) void detachContextPanel({ restoreFrom: new Set(owners) });
    });
  }

  return () => {
    for (const unsubscribe of unsubscribers) unsubscribe();
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('openchamber:context-window-closed', onDesktopClosed);
    stopWaiting();
    failGuestOpens(current);
    setContextActionForwarder(null);
    setPanelCommentSaver(null);
    for (const { finish } of [...current.commentEditReplies.values()]) finish(null);
    channel.close();
    if (owner === current) owner = null;
  };
};
