import { afterDelay } from '@/lib/timing/afterDelay';
import { notePendingAccountPushRemoval, removeAccountPushFor, settlePendingAccountPushRemoval } from '@/lib/account/phoneAccount';
import { phoneAccountApiUrl, setPhoneAccountSwitch } from '@/lib/account/phoneAccountSwitch';
import { useAccountLinkStore } from '@/lib/account/accountLinkStore';
import React from 'react';
import { z } from 'zod';
import { Capacitor } from '@capacitor/core';

import { isCapacitorApp } from '@/lib/platform';
import { withDeadline } from '@/lib/timing/withDeadline';
import { accountActions, accountsAvailableIn, useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';
import { subscribeToNativeShortcutRequests } from '@/lib/nativeShortcutRequests';
import {
  reportSkippedSharedFiles,
  subscribeToNativeSharedFiles,
  type RejectedSharedFile,
} from '@/lib/nativeSharedFiles';
import { keepWorkDraftOwnSlot } from '@/lib/chatDraftPersistence';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { createSessionDraftId } from '@/stores/useSessionDraftsStore';
import { useQuotaStore } from '@/stores/useQuotaStore';
import type { QuotaProviderId } from '@/types';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { guardGuestPageLeave } from '@/lib/guests/page-dirty';
import { openSession, openSessionForNotice } from '@/lib/router/openSessionFromRoute';
import { openWorkflowRunFromLink } from '@/lib/workflows/panel';
import { isLinkIdentifier } from '@/lib/router/messageFocus';
import { connectMobileUncover, type MobileUncover } from '@/lib/mobileWorkspaceTabs';
import { requestTrackerItemOpen } from '@/lib/trackerItemRequests';
import { openTriggeredRunFromLink } from '@/lib/workflows/triggered';
import { openExtensionFromLink } from '@/lib/guests/open-extension-from-link';

import { parseDeepLink, type DeepLinkIntent, type SessionsFilter, type ViewTarget } from './deepLinks';
import type { SavedInstanceSwitchOutcome } from './mobileConnections';
import { writePushSealDeviceIds } from './mobilePushSealKey';
import { activeServerIsNot, activeServerTarget, switchToNotifiedInstance } from './notificationInstanceSwitch';


interface DeepLinkHandlers {
  uncover?: MobileUncover;
  showChat?: () => void;
  openSessions?: (filter?: SessionsFilter) => void;
  openView?: (target: ViewTarget) => void;
  openChanges?: (options?: { path?: string; staged?: boolean }) => void;
  openSettings?: (section?: string) => void;
  openPages?: () => void;
}

type ShortcutNewSessionIntent = { type: 'shortcut-new-session'; projectId?: string; text?: string; dictate?: boolean };

type SharedFilesIntent = {
  type: 'shared-files';
  files: File[];
  text: string | null;
  rejected: RejectedSharedFile[];
  accept?: () => void;
};

type NavigationIntent = (DeepLinkIntent & { onArrive?: () => void }) | ShortcutNewSessionIntent;

export type InstanceTarget = { serverId?: string; instanceId?: string };

type InstanceSwitcher = (target: InstanceTarget) => Promise<SavedInstanceSwitchOutcome>;

const targetKey = (target: InstanceTarget): string | null => (target.serverId || target.instanceId ? `${target.serverId ?? ''}|${target.instanceId ?? ''}` : null);

let handlers: DeepLinkHandlers = {};
let launchUrlConsumed = false;

export const openShortcutSession = (intent: ShortcutNewSessionIntent): void => {
  const store = useSessionUIStore.getState();
  const project = intent.projectId
    ? useProjectsStore.getState().projects.find((entry) => entry.id === intent.projectId) ?? null
    : null;
  store.openNewSessionDraft(project ? { selectedProjectId: project.id } : undefined);
  if (intent.dictate) {
    useInputStore.getState().requestDraftDictation(useSessionUIStore.getState().newSessionDraft.draftId);
  }
  const text = intent.text?.trim();
  if (!text) return;
  if (intent.projectId && !project) {
    useInputStore.getState().setPendingInputText(text, 'append');
    return;
  }
  useInputStore.getState().requestDraftSubmit(useSessionUIStore.getState().newSessionDraft.draftId, text);
};

export const openSharedFilesSession = (intent: SharedFilesIntent): boolean => {
  if (intent.files.length === 0 && !intent.text) {
    reportSkippedSharedFiles(intent.rejected);
    intent.accept?.();
    return true;
  }
  const projects = useProjectsStore.getState();
  const project = projects.getActiveProject() ?? projects.projects[0] ?? null;
  if (!project && !projects.hasServerSnapshot && !projects.serverSnapshotFailed) return false;
  const workDraftId = createSessionDraftId();
  keepWorkDraftOwnSlot(workDraftId);
  useSessionUIStore.getState().openNewSessionDraft(project
    ? { workDraftId, selectedProjectId: project.id }
    : { workDraftId, target: 'chat' });
  const draftId = useSessionUIStore.getState().newSessionDraft.draftId;
  useInputStore.getState().requestDraftContent(draftId, intent);
  return true;
};

const execute = (intent: NavigationIntent): boolean => {
  switch (intent.type) {
    case 'shortcut-new-session':
      if (!handlers.showChat) return false;
      guardGuestPageLeave(() => {
        handlers.showChat?.();
        openShortcutSession(intent);
      });
      return true;

    case 'session': {
      const { sessionId, workflowRunId } = intent;
      if (!workflowRunId) {
        guardGuestPageLeave(() => {
          void openSessionForNotice(sessionId, {
            directory: intent.directory ?? null,
            messageId: intent.messageId ?? null,
            onArrive: intent.onArrive,
          });
        });
        return true;
      }
      if (!handlers.showChat) return false;
      guardGuestPageLeave(() => {
        handlers.showChat?.();
        void openSession(sessionId, { directory: intent.directory ?? null }).then(() => openWorkflowRunFromLink(sessionId, workflowRunId));
      });
      return true;
    }

    case 'account-api':
      return true;

    case 'tracker-item':
      requestTrackerItemOpen({ url: intent.url, directory: intent.directory ?? null });
      return true;

    case 'workflow-run':
      if (!handlers.showChat) return false;
      guardGuestPageLeave(() => {
        handlers.showChat?.();
        openTriggeredRunFromLink(intent.directory, intent.runId);
      });
      return true;

    case 'extension':
      if (!handlers.showChat) return false;
      void openExtensionFromLink(intent.guestId);
      return true;

    case 'new-session': {
      guardGuestPageLeave(() => {
        const store = useSessionUIStore.getState();
        store.openNewSessionDraft();
        if (intent.directory || intent.projectId) {
          store.setNewSessionDraftTarget({
            directoryOverride: intent.directory ?? null,
            projectId: intent.projectId ?? null,
            selectedProjectId: intent.projectId ?? null,
          });
        }
      });
      return true;
    }

    case 'sessions':
      if (!handlers.openSessions) return false;
      if (intent.filter === 'attention') {
        guardGuestPageLeave(() => {
          handlers.openSessions?.(intent.filter);
        });
        return true;
      }
      handlers.openSessions(intent.filter);
      return true;

    case 'status':
      if (!handlers.openSessions) return false;
      handlers.openSessions();
      return true;


    case 'pages':
      if (!handlers.openPages) return false;
      guardGuestPageLeave(() => {
        handlers.openPages?.();
      });
      return true;

    case 'view':
      if (!handlers.openView) return false;
      handlers.openView(intent.target);
      return true;

    case 'changes':
      if (!handlers.openChanges) return false;
      handlers.openChanges({ path: intent.path, staged: intent.staged });
      return true;

    case 'account-link':
      if (!handlers.openSettings) return false;
      useAccountLinkStore.getState().put(intent.link);
      handlers.openSettings('account');
      return true;

    case 'settings':
      if (!handlers.openSettings) return false;
      if (intent.section === 'usage' && intent.providerId) {
        // SAFETY: parseDeepLink admits only well-formed provider ids, and the widgets send ids
        // taken from the quota store's own results.
        useQuotaStore.getState().setSelectedProvider(intent.providerId as QuotaProviderId);
      }
      handlers.openSettings(intent.section);
      return true;
  }
};

type LinkReadiness = 'offline' | 'connected' | 'initialized';

export const createDeepLinkQueue = <Intent extends { type: string } & InstanceTarget>(run: (intent: Intent) => boolean, serverIsNot: (target: InstanceTarget) => boolean = () => false, activeTarget: () => InstanceTarget | null = () => null) => {
  let readiness: LinkReadiness = 'offline';
  let pending: Intent | null = null;
  let switchToServer: InstanceSwitcher | null = null;
  let switching: Promise<void> | null = null;
  let waitingForSwitchedRuntime = false;
  let heldFor: InstanceTarget | null = null;

  const switchThenFlush = (switcher: InstanceSwitcher, target: InstanceTarget, key: string): Promise<void> => switcher(target).then((outcome) => {
    switching = null;
    if (!pending || targetKey(pending) !== key) return flush();
    if (outcome === 'unavailable') {
      pending = null;
      return undefined;
    }
    if (outcome === 'switched') {
      waitingForSwitchedRuntime = true;
      readiness = 'offline';
      return undefined;
    }
    const resolved = activeTarget();
    heldFor = { serverId: resolved?.serverId ?? pending.serverId, instanceId: resolved?.instanceId ?? pending.instanceId };
    pending.serverId = undefined;
    pending.instanceId = undefined;
    return flush();
  }, () => {
    switching = null;
    pending = null;
  });

  const flush = (): Promise<void> => {
    if (switching) return switching;
    if (!pending || waitingForSwitchedRuntime) return Promise.resolve();
    const intent = pending;
    const key = targetKey(intent);
    if (key && switchToServer) {
      switching = switchThenFlush(switchToServer, { serverId: intent.serverId, instanceId: intent.instanceId }, key);
      return switching;
    }
    if (readiness === 'offline' || (readiness === 'connected' && intent.type !== 'session')) return Promise.resolve();
    pending = null;
    if (heldFor && serverIsNot(heldFor)) return Promise.resolve();
    if (!run(intent)) pending = intent;
    return Promise.resolve();
  };

  return {
    hasPendingSession: () => pending?.type === 'session',
    take: (matches: (intent: Intent) => boolean): Intent | null => {
      if (!pending || switching || !matches(pending)) return null;
      const taken = pending;
      pending = null;
      return taken;
    },
    apply: (intent: Intent): Promise<void> => {
      pending = intent;
      heldFor = null;
      return flush();
    },
    setReady: (value: LinkReadiness, switcher: InstanceSwitcher | null): Promise<void> => {
      readiness = value;
      switchToServer = switcher;
      if (value !== 'offline') waitingForSwitchedRuntime = false;
      return flush();
    },
    flush,
  };
};

const queue = createDeepLinkQueue<NavigationIntent>(execute, activeServerIsNot, activeServerTarget);
export const hasPendingSessionLink = queue.hasPendingSession;
const shareQueue = createDeepLinkQueue<SharedFilesIntent>(openSharedFilesSession);
useProjectsStore.subscribe((state, previous) => {
  if (
    state.projects === previous.projects
    && state.hasServerSnapshot === previous.hasServerSnapshot
    && state.serverSnapshotFailed === previous.serverSnapshotFailed
  ) return;
  queueMicrotask(() => void shareQueue.flush());
});

let openWelcomeAccount: (() => void) | null = null;
let offlinePages: (() => void) | null = null;

const isAccountSettings = (intent: NavigationIntent): boolean => intent.type === 'settings' && intent.section === 'account';

const ACCOUNT_PUSH_REMOVAL_WAIT_MS = 5_000;
const ACCOUNT_LINK_WAIT_MS = 30_000;

const switchPhoneAccountApi = async (apiUrl: string | null, relayUrl: string | null): Promise<void> => {
  const current = phoneAccountApiUrl();
  if (apiUrl === null && current) {
    notePendingAccountPushRemoval(current);
    const removed = await withDeadline(ACCOUNT_PUSH_REMOVAL_WAIT_MS, removeAccountPushFor(current), 'account push removal').catch(() => false);
    if (removed) notePendingAccountPushRemoval(null);
    await writePushSealDeviceIds([]).catch(() => undefined);
  }
  if (setPhoneAccountSwitch(apiUrl, relayUrl)) window.location.reload();
};

const isAccountIntent = (intent: NavigationIntent): boolean => intent.type === 'account-link' || isAccountSettings(intent);

const whenAccountsAvailable = (open: () => void): void => {
  if (isCapacitorApp() && !phoneAccountApiUrl()) return;
  const known = useOpenChamberAccountStore.getState().status;
  if (known) {
    if (accountsAvailableIn(known)) open();
    return;
  }
  let settled = false;
  const settle = (status: ReturnType<typeof useOpenChamberAccountStore.getState>['status']) => {
    if (settled || status === null) return;
    settled = true;
    stop();
    cancelWait();
    if (accountsAvailableIn(status)) open();
  };
  const stop = useOpenChamberAccountStore.subscribe((state) => settle(state.status));
  const cancelWait = afterDelay(ACCOUNT_LINK_WAIT_MS, () => { settled = true; stop(); });
  void accountActions.load().then(() => settle(useOpenChamberAccountStore.getState().status));
};

const routeDeepLinkIntent = (intent: NavigationIntent): void => {
  if (openWelcomeAccount && isAccountSettings(intent)) {
    openWelcomeAccount();
    return;
  }
  if (intent.type === 'pages' && offlinePages) {
    offlinePages();
    return;
  }
  void queue.apply(intent);
};

const applyDeepLinkIntent = (intent: NavigationIntent): void => {
  if (intent.type === 'account-api') {
    if (isCapacitorApp()) void switchPhoneAccountApi(intent.apiUrl, intent.relayUrl);
    return;
  }
  if (isAccountIntent(intent)) {
    whenAccountsAvailable(() => routeDeepLinkIntent(intent));
    return;
  }
  routeDeepLinkIntent(intent);
};

export const routeAccountLinksToWelcome = (open: () => void): (() => void) => {
  openWelcomeAccount = open;
  if (queue.take(isAccountSettings)) open();
  return () => {
    if (openWelcomeAccount === open) openWelcomeAccount = null;
  };
};

export const openPagesWhileOffline = (open: () => void): (() => void) => {
  offlinePages = open;
  if (queue.take((intent) => intent.type === 'pages')) open();
  return () => {
    if (offlinePages === open) offlinePages = null;
  };
};

export const openDeepLinkUrl = (raw: string): void => applyDeepLinkUrl(raw);

const applyDeepLinkUrl = (raw: string | null | undefined): void => {
  const intent = parseDeepLink(raw);
  if (intent) {
    applyDeepLinkIntent(intent);
  }
};

const notificationTapDataSchema = z.object({
  serverId: z.string().min(1).optional().catch(undefined),
  instanceId: z.string().min(1).optional().catch(undefined),
  sessionId: z.string().min(1).optional().catch(undefined),
  messageId: z.string().min(1).optional().catch(undefined),
  url: z.string().optional().catch(undefined),
});

export type NotificationTapData = z.input<typeof notificationTapDataSchema>;

export const notificationTapIntent = (data: NotificationTapData | null | undefined): DeepLinkIntent | null => {
  const parsed = notificationTapDataSchema.safeParse(data ?? {});
  if (!parsed.success) return null;
  const { serverId, instanceId, sessionId, messageId, url } = parsed.data;
  const fromUrl = parseDeepLink(url);
  const fromData: DeepLinkIntent | null = sessionId ? { type: 'session', sessionId } : null;
  if (fromData && messageId && isLinkIdentifier(messageId)) fromData.messageId = messageId;
  const intent: DeepLinkIntent | null = fromUrl ?? fromData;
  if (intent?.type === 'session' || intent?.type === 'tracker-item' || intent?.type === 'workflow-run' || intent?.type === 'extension') {
    if (serverId) intent.serverId = serverId;
    if (instanceId) intent.instanceId = instanceId;
  }
  return intent;
};

export const useDeepLinkHandlers = (next: DeepLinkHandlers): void => {
  React.useEffect(() => {
    handlers = next;
    const disconnectUncover = next.uncover ? connectMobileUncover(next.uncover) : null;
    void queue.flush();
    void shareQueue.flush();
    return () => {
      disconnectUncover?.();
      if (handlers === next) {
        handlers = {};
      }
    };
  }, [next]);
};

export const useDeepLinkSource = (readiness: LinkReadiness): void => {
  React.useEffect(() => {
    void queue.setReady(readiness, switchToNotifiedInstance);
    void shareQueue.setReady(readiness, null);
  }, [readiness]);

  React.useEffect(() => {
    if (!isCapacitorApp()) return;
    let disposed = false;
    const cleanup: Array<() => void> = [];
    const settlePushRemoval = () => { void settlePendingAccountPushRemoval(); };
    settlePushRemoval();
    window.addEventListener('online', settlePushRemoval);
    cleanup.push(() => window.removeEventListener('online', settlePushRemoval));

    void import('@capacitor/app')
      .then(async ({ App }) => {
        if (disposed) return;
        const handle = await App.addListener('appUrlOpen', (event) => {
          applyDeepLinkUrl(event?.url);
        });
        if (disposed) {
          void handle.remove();
          return;
        }
        cleanup.push(() => void handle.remove());
        // external: https://capacitorjs.com/docs/apis/app#getlaunchurl Android cold-launch URLs require getLaunchUrl and are consumed once per process.
        if (!launchUrlConsumed && Capacitor.getPlatform() === 'android') {
          launchUrlConsumed = true;
          const initial = await App.getLaunchUrl().catch(() => null);
          if (!disposed && initial?.url) applyDeepLinkUrl(initial.url);
        }
      })
      .catch(() => undefined);

    cleanup.push(subscribeToNativeShortcutRequests((request) => {
      applyDeepLinkIntent({ type: 'shortcut-new-session', projectId: request.projectId, text: request.text, dictate: request.dictate });
    }));

    cleanup.push(subscribeToNativeSharedFiles((payload, accept) => {
      void shareQueue.apply({ type: 'shared-files', files: payload.files, text: payload.text, rejected: payload.rejected, accept });
    }));

    void import('@capacitor/push-notifications')
      .then(async ({ PushNotifications }) => {
        if (disposed) return;
        const handle = await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
          const intent = notificationTapIntent(action?.notification?.data);
          if (intent?.type === 'session') {
            applyDeepLinkIntent({ ...intent, onArrive: () => handlers.showChat?.() });
          } else if (intent) {
            applyDeepLinkIntent(intent);
          }
        });
        if (disposed) {
          void handle.remove();
          return;
        }
        cleanup.push(() => void handle.remove());
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      cleanup.forEach((remove) => remove());
    };
  }, []);
};
