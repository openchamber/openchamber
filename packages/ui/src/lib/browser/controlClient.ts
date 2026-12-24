import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import type { BrowserControlRequestContext } from './controlEvents';
import { normalizeContextPanelDirectoryKey } from '@/stores/useUIStore';
import { canDriveBrowserPage } from './hostCapability';
import { nodeIdOfLocation } from '@/lib/locations/location';
import {
  isPreferredElsewhere,
  noteBrowserPreferredConnection,
  noteBrowserStreamConnection,
  startReportingBrowserInput,
  stopReportingBrowserInput,
} from './preferredClient';

type BrowserControlRequest = {
  readonly requestId: string;
  readonly action: string;
  readonly parameters: Record<string, unknown>;
  readonly context: BrowserControlRequestContext;
  readonly preferredConnectionId: string | null;
  readonly expiresAt: number | null;
};

type BrowserTabOwnership = {
  readonly directory: string;
  readonly ownerSessionId: string | null;
};

type BrowserController = BrowserTabOwnership & {
  readonly tabId: string;
  readonly describe: () => { title: string; url: string };
  readonly visible?: boolean;
  readonly run: (
    action: string,
    parameters: Record<string, unknown>,
    actingSessionId: string | null,
    expiresAt: number | null,
  ) => Promise<unknown>;
};

type SleepingBrowserTab = BrowserTabOwnership & {
  readonly tabId: string;
  readonly describe: () => { title: string; url: string };
  readonly wake: () => void;
};

type RegisteredTab = BrowserController | SleepingBrowserTab;

type BrowserOpener = (url: string, context: BrowserControlRequestContext, options?: { usesUserLogins?: boolean }) => string | null;

type BrowserCloser = (directory: string, tabId: string) => boolean;

type Caller = {
  readonly sessionId: string | null;
  readonly directory: string | null;
};

const callerOf = (context: BrowserControlRequestContext): Caller => ({
  sessionId: context.sessionId,
  directory: context.directory ? normalizeContextPanelDirectoryKey(context.directory) : null,
});

const VIEW_ATTACH_TIMEOUT_MS = 2_000;
const settledPageSchema = z.object({
  title: z.string(),
  settled: z.boolean(),
  dialogs: z.array(z.unknown()).optional(),
  note: z.string().optional(),
});
const OPEN_ANSWER_BUDGET_MS = 40_000;
const VIEW_ATTACH_POLL_MS = 50;

const UNKNOWN_TAB_CLAIM_DELAY_MS = 400;

const PREFERRED_CLIENT_HEAD_START_MS = 1_500;

const controllers = new Map<string, BrowserController>();
const sleepingTabs = new Map<string, SleepingBrowserTab>();
let shownDirectory: string | null = null;
let shownTabId: string | null = null;
const lastTabBySession = new Map<string, string>();
let opener: BrowserOpener | null = null;
let closer: BrowserCloser | null = null;
let activityListener: ((directory: string, tabId: string) => void) | null = null;
let unsubscribe: (() => void) | null = null;

const claimRequest = async ({ requestId, context, action }: BrowserControlRequest): Promise<boolean> => {
  try {
    const remote = nodeIdOfLocation(context.directory) !== null;
    const response = await runtimeFetch('/api/browser-control/claim', {
      method: 'POST',
      directory: remote ? context.directory : null,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(remote ? { requestId, sessionId: context.sessionId, action } : { requestId }),
    });
    if (!response.ok) return false;
    const body = await response.json() as { granted?: boolean };
    return body?.granted === true;
  } catch {
    return false;
  }
};

type ActionOutcome = { ok: boolean; data?: unknown; error?: string };

const postResult = async ({ requestId, context, action }: BrowserControlRequest, outcome: ActionOutcome): Promise<void> => {
  try {
    const remote = nodeIdOfLocation(context.directory) !== null;
    const captureRoute = action === 'browser.capture' && (outcome.ok || remote);
    const post = (path: string, result: ActionOutcome) => runtimeFetch(path, {
      method: 'POST',
      directory: remote ? context.directory : null,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(remote ? { requestId, sessionId: context.sessionId, action, ...result } : { requestId, ...result }),
    });
    let response = await post(captureRoute ? '/api/browser-control/capture-result' : '/api/browser-control/result', outcome).catch((error: unknown) => {
      if (!captureRoute) throw error;
      return null;
    });
    if (!response?.ok && captureRoute) {
      const deliveryError = response
        ? `The server rejected the browser screenshot (HTTP ${response.status}). No screenshot was saved.`
        : 'The browser screenshot could not be delivered.';
      const error = outcome.ok ? deliveryError : outcome.error ?? deliveryError;
      response = await post('/api/browser-control/result', { ok: false, error });
    }
    if (response && !response.ok) {
      console.warn(
        `[browser-control] the server rejected the result for ${requestId} (HTTP ${response.status}); `
        + 'the agent will see this action time out',
      );
    }
  } catch (error) {
    console.warn(`[browser-control] could not deliver the result for ${requestId}:`, error);
  }
};

const keyFor = (directory: string, tabId: string): string => JSON.stringify([directory, tabId]);

const registeredTabs = (): RegisteredTab[] => [
  ...controllers.values(),
  ...[...sleepingTabs.values()].filter((tab) => !controllers.has(keyFor(tab.directory, tab.tabId))),
];

const exactTab = (directory: string | null, tabId: string): RegisteredTab | null => {
  if (!directory) return null;
  const key = keyFor(directory, tabId);
  return controllers.get(key) ?? sleepingTabs.get(key) ?? null;
};

const namedTab = (tabId: string, directory: string | null): RegisteredTab | null => {
  const local = exactTab(directory, tabId) ?? exactTab(shownDirectory, tabId);
  if (local) return local;
  const matches = registeredTabs().filter((tab) => tab.tabId === tabId);
  return matches.length === 1 ? matches[0] : null;
};

const waitForTab = async (directory: string | null, tabId: string): Promise<BrowserController | null> => {
  const deadline = Date.now() + VIEW_ATTACH_TIMEOUT_MS;
  do {
    const tab = directory ? exactTab(directory, tabId) : namedTab(tabId, directory);
    if (tab && 'run' in tab) return tab;
    await new Promise((resolve) => setTimeout(resolve, VIEW_ATTACH_POLL_MS));
  } while (Date.now() < deadline);
  return null;
};

const canUseTab = (caller: Caller, tab: RegisteredTab): boolean => {
  const node = nodeIdOfLocation(caller.directory);
  return !node || (caller.sessionId !== null && tab.ownerSessionId === caller.sessionId && nodeIdOfLocation(tab.directory) === node);
};

const defaultTabFor = (caller: Caller): RegisteredTab | null => {
  const visible = [...controllers.values()].find((tab) => tab.visible && (!caller.directory || tab.directory === caller.directory));
  const shown = visible ?? (shownTabId ? exactTab(shownDirectory, shownTabId) : null);
  if (!caller.sessionId) {
    if (shown) return shown;
    const onScreen = registeredTabs().filter((tab) => tab.directory === shownDirectory);
    return onScreen.filter((tab) => 'run' in tab).at(-1) ?? onScreen.at(-1) ?? null;
  }

  if (shown?.ownerSessionId === caller.sessionId && canUseTab(caller, shown)) return shown;
  const owned = registeredTabs().filter((tab) => tab.ownerSessionId === caller.sessionId && canUseTab(caller, tab));
  const last = lastTabBySession.get(caller.sessionId);
  const own = owned.find((tab) => tab.tabId === last) ?? owned.at(-1);
  if (own) return own;

  return shown?.ownerSessionId === null && canUseTab(caller, shown) && (!caller.directory || shown.directory === caller.directory) ? shown : null;
};

const viewForTab = async (tab: RegisteredTab): Promise<BrowserController | null> => {
  const current = exactTab(tab.directory, tab.tabId);
  if (!current) return null;
  if ('run' in current) return current;
  current.wake();
  return waitForTab(current.directory, current.tabId);
};

type TabOwner = 'you' | 'user' | 'another session';

type ListedTab = { id: string; title: string; url: string; owner: TabOwner; active: boolean };

const listTabs = (caller: Caller): ListedTab[] => {
  const active = defaultTabFor(caller);
  return registeredTabs()
    .filter((tab) => canUseTab(caller, tab))
    .filter((tab) => !caller.sessionId
      || !caller.directory
      || tab.ownerSessionId === caller.sessionId
      || tab.directory === caller.directory)
    .map((tab) => {
      let described = { title: '', url: '' };
      try {
        described = tab.describe();
      } catch {
        // A view that cannot say what it shows is still a tab the agent may name.
      }
      const owner: TabOwner = tab.ownerSessionId === null
        ? 'user'
        : tab.ownerSessionId === caller.sessionId ? 'you' : 'another session';
      return { id: tab.tabId, title: described.title, url: described.url, owner, active: tab === active };
    });
};

const unloadableTabError = (tabId: string): string => (
  `The browser tab ${tabId} could not be loaded. Try again, or open the page in a new tab with browser.open.`
);

const unknownTabError = (tabId: string): string => (
  `There is no browser tab with id ${tabId}. Call browser.snapshot to list the open tabs, or omit tabId to use this session's own tab.`
);

const noTabForSessionError = (caller: Caller): string => {
  if (nodeIdOfLocation(caller.directory)) return 'This remote session has no tab of its own. Open a page with browser.open first.';
  const tabs = listTabs(caller);
  const listing = tabs.length > 0
    ? ` Open tabs:\n${tabs.map((tab) => `- ${tab.id}: ${tab.title || 'Untitled'} ${tab.url || '(no URL)'} (opened by ${tab.owner})`).join('\n')}`
    : '';
  return 'This session has no browser tab of its own, and the user is not looking at a tab of theirs in this session\'s project. '
    + 'Nothing was changed. Open the page with browser.open, or pass tabId to work in a tab the user points you to.'
    + listing;
};

const noOwnedTabError = (): string => (
  'This session has no browser tab of its own to close. '
  + 'Agent actions never close a tab the user opened. '
  + 'Open a page with browser.open first, or name a tab this session opened with tabId.'
);

const notOwnedTabError = (tabId: string): string => (
  `The browser tab ${tabId} was not opened by this session, so it was not closed. `
  + 'Agent actions never close a tab the user or another session opened. '
  + 'Name a tab from browser.snapshot whose owner is you.'
);

const noSessionCloseError = (): string => (
  'This browser.close did not come from a session, so there is no tab it opened to close. Nothing was closed.'
);

const displayOnlyViewportNote = (
  'This client can display a page but cannot drive one, so the viewport was not applied. '
  + 'browser.resize is not available here.'
);

const answer = (request: BrowserControlRequest, outcome: ActionOutcome): Promise<void> => (
  postResult(request, request.action === 'browser.open' && outcome.ok
    ? { ...outcome, data: Object.assign({}, outcome.data, { drivable: canDriveBrowserPage() }) }
    : outcome)
);

const handleCloseRequest = async (
  request: BrowserControlRequest,
  caller: Caller,
  explicitTabId: string | null,
): Promise<void> => {
  if (!caller.sessionId) {
    if (!await claimRequest(request)) return;
    await answer(request, { ok: false, error: noSessionCloseError() });
    return;
  }

  const target = explicitTabId === null ? defaultTabFor(caller) : namedTab(explicitTabId, caller.directory);
  const tabId = explicitTabId ?? (target?.ownerSessionId === caller.sessionId ? target.tabId : null);

  if (tabId === null) {
    await new Promise((resolve) => setTimeout(resolve, UNKNOWN_TAB_CLAIM_DELAY_MS));
    if (!await claimRequest(request)) return;
    await answer(request, { ok: false, error: noOwnedTabError() });
    return;
  }

  let tab = target;
  if (!tab) {
    if (controllers.size === 0 && sleepingTabs.size === 0 && !closer) return;
    await new Promise((resolve) => setTimeout(resolve, UNKNOWN_TAB_CLAIM_DELAY_MS));
    tab = namedTab(tabId, caller.directory);
    if (!tab) {
      if (!await claimRequest(request)) return;
      await answer(request, { ok: false, error: unknownTabError(tabId) });
      return;
    }
  }

  if (tab.ownerSessionId !== caller.sessionId || !canUseTab(caller, tab)) {
    if (!await claimRequest(request)) return;
    await answer(request, { ok: false, error: notOwnedTabError(tabId) });
    return;
  }

  if (!await claimRequest(request)) return;
  const closed = closer ? closer(tab.directory, tabId) : false;
  if (!closed) {
    await answer(request, {
      ok: false,
      error: closer
        ? `The browser tab ${tabId} could not be closed.`
        : 'There is no browser here to close a tab in.',
    });
    return;
  }
  if (caller.sessionId && lastTabBySession.get(caller.sessionId) === tabId) {
    lastTabBySession.delete(caller.sessionId);
  }
  await answer(request, { ok: true, data: { closed: true, tabId } });
};

const handleRequest = async (request: BrowserControlRequest): Promise<void> => {
  const isOpen = request.action === 'browser.open';
  const isClose = request.action === 'browser.close';
  const caller = callerOf(request.context);
  const { tabId: rawTabId, ...parameters } = request.parameters;
  const tabId = rawTabId === undefined ? null : String(rawTabId);

  if (isClose) {
    await handleCloseRequest(request, caller, tabId);
    return;
  }

  if (tabId !== null) {
    let tab = namedTab(tabId, caller.directory);
    if (!tab) {
      if (controllers.size === 0 && sleepingTabs.size === 0 && !opener) return;
      await new Promise((resolve) => setTimeout(resolve, UNKNOWN_TAB_CLAIM_DELAY_MS));
      tab = namedTab(tabId, caller.directory);
    }
    if (!await claimRequest(request)) return;
    if (!tab) {
      await answer(request, { ok: false, error: unknownTabError(tabId) });
      return;
    }
    if (caller.sessionId && tab.ownerSessionId === caller.sessionId) lastTabBySession.set(caller.sessionId, tabId);
    await answerFromTab(request, caller, tab, parameters);
    return;
  }

  let target = defaultTabFor(caller);
  const usesOpener = isOpen && opener !== null;
  const usesSessionTab = !usesOpener && caller.sessionId !== null && target?.ownerSessionId === caller.sessionId;
  if (!target && !usesOpener && !caller.sessionId) return;
  const fallsBack = !usesOpener && caller.sessionId !== null && !usesSessionTab;
  const yieldsToPreferred = !usesSessionTab && (target || usesOpener
    ? isPreferredElsewhere(request.preferredConnectionId)
    : request.preferredConnectionId !== null);
  const claimDelay = (fallsBack ? UNKNOWN_TAB_CLAIM_DELAY_MS : 0)
    + (yieldsToPreferred ? PREFERRED_CLIENT_HEAD_START_MS : 0);
  if (claimDelay > 0) {
    await new Promise((resolve) => setTimeout(resolve, claimDelay));
    if (request.action === 'browser.snapshot') target = defaultTabFor(caller);
  }
  if (!await claimRequest(request)) return;

  try {
    const url = typeof request.parameters.url === 'string' ? request.parameters.url : '';
    if (isOpen && !url) {
      await answer(request, { ok: false, error: 'url is required' });
      return;
    }
    const openStartedAt = Date.now();
    const openedTabId = isOpen && opener ? opener(url, request.context) : null;
    if (isOpen && !openedTabId && !target) {
      await answer(request, { ok: false, error: 'There is no browser here to open the page in.' });
      return;
    }
    if (openedTabId) {
      if (caller.sessionId) lastTabBySession.set(caller.sessionId, openedTabId);

      const requestedViewport = typeof request.parameters.viewport === 'string'
        ? request.parameters.viewport
        : '';
      const resize = Boolean(requestedViewport) && requestedViewport !== 'fill';
      const settle = canDriveBrowserPage();
      if (!resize && !settle) {
        await answer(request, { ok: true, data: { url, opened: true, tabId: openedTabId } });
        return;
      }

      const attached = await waitForTab(caller.directory ?? shownDirectory, openedTabId);
      if (!attached && !resize) {
        await answer(request, { ok: true, data: { url, opened: true, tabId: openedTabId, settled: false } });
        return;
      }
      if (!attached) {
        await answer(request, {
          ok: true,
          data: {
            url,
            opened: true,
            tabId: openedTabId,
            viewportApplied: false,
            note: settle
              ? 'The panel had no browser view yet, so the viewport was not applied. Call browser.resize now that one exists.'
              : displayOnlyViewportNote,
          },
        });
        return;
      }

      const resized = resize
        ? await attached.run('browser.resize', { viewport: requestedViewport }, caller.sessionId, request.expiresAt)
        : null;
      const viewport = resized && typeof resized === 'object'
        ? (resized as { viewport?: unknown }).viewport ?? null
        : null;
      const budgetMs = Math.max(0, OPEN_ANSWER_BUDGET_MS - (Date.now() - openStartedAt));
      const settleParameters = request.parameters.dialog === 'accept' ? { budgetMs, dialog: 'accept' } : { budgetMs };
      const page = settle
        ? settledPageSchema.safeParse(
          await attached.run('browser.settle', settleParameters, caller.sessionId, request.expiresAt).catch(() => null),
        )
        : null;
      await answer(request, {
        ok: true,
        data: Object.assign(
          { url, opened: true, tabId: openedTabId },
          resize ? { viewportApplied: true, viewport } : {},
          page ? (page.success ? page.data : { settled: false }) : {},
        ),
      });
      return;
    }

    if (!target) {
      await answer(request, { ok: false, error: noTabForSessionError(caller) });
      return;
    }
    await answerFromTab(request, caller, target, parameters);
  } catch (error) {
    await answer(request, {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

const answerFromTab = async (
  request: BrowserControlRequest,
  caller: Caller,
  tab: RegisteredTab,
  parameters: BrowserControlRequest['parameters'],
): Promise<void> => {
  if (nodeIdOfLocation(caller.directory) && !canUseTab(caller, tab)) {
    await answer(request, { ok: false, error: 'A remote session can use only browser tabs it opened from its own machine.' });
    return;
  }
  const view = await viewForTab(tab);
  await answer(request, view
    ? await runAction(view, caller, request.action, parameters, request.expiresAt)
    : { ok: false, error: unloadableTabError(tab.tabId) });
};

const runAction = async (
  controller: BrowserController,
  caller: Caller,
  action: string,
  parameters: BrowserControlRequest['parameters'],
  expiresAt: number | null,
): Promise<ActionOutcome> => {
  activityListener?.(controller.directory, controller.tabId);
  try {
    const data = await controller.run(action, parameters, caller.sessionId, expiresAt);
    if (action === 'browser.snapshot' && Object(data) === data) {
      return { ok: true, data: { ...Object(data), tabs: listTabs(caller) } };
    }
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
};

const ensureSubscribed = (): void => {
  if (unsubscribe) return;
  startReportingBrowserInput();
  unsubscribe = subscribeOpenchamberEvents((event) => {
    if (event.type === 'event-stream-ready') {
      noteBrowserStreamConnection(event.connectionId);
      return;
    }
    if (event.type === 'browser-control-preferred') {
      noteBrowserPreferredConnection(event.connectionId);
      return;
    }
    if (event.type !== 'browser-control-request') return;
    void handleRequest({
      requestId: event.requestId,
      action: event.action,
      parameters: event.parameters,
      context: event.context,
      preferredConnectionId: event.preferredConnectionId,
      expiresAt: event.timeoutMs === null ? null : Date.now() + event.timeoutMs,
    });
  });
};

const releaseIfIdle = (): void => {
  if (controllers.size > 0 || sleepingTabs.size > 0 || opener || closer || !unsubscribe) return;
  unsubscribe();
  unsubscribe = null;
  stopReportingBrowserInput();
};

export const registerBrowserController = (controller: BrowserController): (() => void) => {
  const key = keyFor(controller.directory, controller.tabId);
  controllers.set(key, controller);
  ensureSubscribed();
  return () => {
    if (controllers.get(key) === controller) controllers.delete(key);
    releaseIfIdle();
  };
};

export const registerSleepingBrowserTab = (tab: SleepingBrowserTab): (() => void) => {
  const key = keyFor(tab.directory, tab.tabId);
  sleepingTabs.set(key, tab);
  ensureSubscribed();
  return () => {
    if (sleepingTabs.get(key) === tab) sleepingTabs.delete(key);
    releaseIfIdle();
  };
};

export const setShownBrowserTab = (directory: string, tabId: string | null): void => {
  if (shownDirectory !== directory) shownTabId = null;
  shownDirectory = directory;
  if (tabId) shownTabId = tabId;
};

export const registerBrowserTabActivity = (listener: (directory: string, tabId: string) => void): (() => void) => {
  activityListener = listener;
  return () => {
    if (activityListener === listener) activityListener = null;
  };
};

export const openBrowserTabForSession = (url: string, context: BrowserControlRequestContext, options?: { usesUserLogins?: boolean }): string | null => (
  opener ? opener(url, context, options) : null
);

export const registerBrowserOpener = (open: BrowserOpener): (() => void) => {
  opener = open;
  ensureSubscribed();
  return () => {
    if (opener === open) opener = null;
    releaseIfIdle();
  };
};

export const registerBrowserCloser = (close: BrowserCloser): (() => void) => {
  closer = close;
  ensureSubscribed();
  return () => {
    if (closer === close) closer = null;
    releaseIfIdle();
  };
};
