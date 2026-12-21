import { GUEST_REQUEST_TIMEOUT_MS, OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL, type ActionResultPayload, type GuestActionItem, type HostActionMessage } from '@openchamber/sdk';
import { toast } from 'sonner';
import { create } from 'zustand';

import type { I18nKey, I18nParams } from '@/lib/i18n';
import { isVSCodeRuntime } from '@/lib/desktop';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { getActiveRelayTunnel } from '@/lib/relay/runtime-tunnel';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { generateUuid } from '@/lib/uuid';
import { machinePathOf, nodeIdOfLocation } from '@/lib/locations/location';
import { machinePluginMode, pluginIdFromMode } from '@/lib/surfaces/modes';
import { resolveEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { machineGuestOfMode } from './machine-store';
import { chatGuestScopeIsCurrent, type ChatGuestScope } from './machine-scope-context';
import { invokeMachineGuest } from './machine-invocation';
import { openGuestSurface } from './open-surface';
import { useGuestItemStore, guestPanelItemOwner } from './item-store';
import type { GuestActionEntry } from './actions.ts';
import { isGuestActive } from './capabilities.ts';
import { FRAME_LOAD_TIMEOUT_MS } from './frame-url.ts';
import { openGuestWithItem } from './dialog-store.ts';
import { mayGuestShowOnPhone } from './phone.ts';
import { useGuestsStore } from './store.ts';

type ActionOutcome = ActionResultPayload | { ok: false; reason: 'timeout' | 'unavailable' };

export type GuestBackgroundAction = {
  id: string;
  guestId: string;
  item: GuestActionItem;
  isActive: () => boolean;
  takeMessage: () => HostActionMessage | null;
  complete: (outcome: ActionOutcome) => void;
};

export const useGuestActionHostStore = create<{ requests: GuestBackgroundAction[] }>(() => ({ requests: [] }));

const isCurrentAction = (entry: GuestActionEntry, item: GuestActionItem, runtimeKey: string, chatScope?: ChatGuestScope | null): boolean => {
  const nodeId = entry.nodeId ?? null;
  if (nodeIdOfLocation(item.directory) !== nodeId) return false;
  if (chatScope) {
    if (!chatGuestScopeIsCurrent(chatScope) || (chatScope.nodeId ?? null) !== nodeId) return false;
    if (item.kind === 'session' || item.kind === 'message' || item.kind === 'selection') {
      if (!chatScope.sessionId || item.sessionId !== chatScope.sessionId) return false;
    }
  } else if (nodeId && item.kind === 'session' && item.sessionId !== useSessionUIStore.getState().currentSessionId) return false;
  const catalog = useGuestsStore.getState();
  if (isVSCodeRuntime() || getRuntimeKey() !== runtimeKey || (!nodeId && catalog.runtimeKey !== runtimeKey)) return false;
  const guest = nodeId ? machineGuestOfMode(machinePluginMode(nodeId, entry.guest.id)) : catalog.guests.find((candidate) => candidate.id === entry.guest.id);
  if (!guest || (!guest.entry && !guest.backgroundEntry) || !isGuestActive(guest)
    || guest.version !== entry.guest.version || guest.revision !== entry.guest.revision || guest.entry !== entry.guest.entry || guest.backgroundEntry !== entry.guest.backgroundEntry) return false;
  const action = guest.actions?.find((candidate) => candidate.id === item.action);
  if (!action || action.where !== item.kind || JSON.stringify(action) !== JSON.stringify(entry.action)) return false;
  if (action.mode !== 'background' && !guest.entry) return false;
  if (action.mode !== 'background' && isMobileSurfaceRuntime() && !mayGuestShowOnPhone(guest, 'panel')) return false;
  if (item.kind === 'message') return !action.roles || action.roles.includes(item.role);
  if (item.kind !== 'session') return true;
  return !item.messages || (action.payload?.includes('messages') === true && guest.capabilities.granted.includes('conversation'));
};

export const ACTION_TIMEOUT_MS = GUEST_REQUEST_TIMEOUT_MS + 15_000;
const ACTION_FEEDBACK_DELAY_MS = 2_000;
const runningActions = new Set<string>();

const runBackgroundAction = (entry: GuestActionEntry, item: GuestActionItem, runtimeKey: string, chatScope?: ChatGuestScope | null): Promise<ActionOutcome> => {
  if (useGuestActionHostStore.getState().requests.length >= 8) return Promise.resolve({ ok: false, reason: 'unavailable' });
  return new Promise((resolve) => {
    const id = generateUuid();
    let active = true;
    let sent = false;
    const isActive = () => active && isCurrentAction(entry, item, runtimeKey, chatScope);
    const complete = (outcome: ActionOutcome) => {
      if (!active) return;
      const authorized = isActive();
      active = false;
      clearTimeout(timer);
      unsubscribeRuntime();
      unsubscribeCatalog();
      useGuestActionHostStore.setState((state) => ({ requests: state.requests.filter((request) => request.id !== id) }));
      resolve(authorized ? outcome : { ok: false, reason: 'unavailable' });
    };
    const budget = getActiveRelayTunnel() ? FRAME_LOAD_TIMEOUT_MS + ACTION_TIMEOUT_MS : ACTION_TIMEOUT_MS;
    const timer = setTimeout(() => complete({ ok: false, reason: 'timeout' }), budget);
    const unsubscribeRuntime = subscribeRuntimeEndpointChanged(() => complete({ ok: false, reason: 'unavailable' }));
    const unsubscribeCatalog = useGuestsStore.subscribe(() => {
      if (!isActive()) complete({ ok: false, reason: 'unavailable' });
    });
    const request: GuestBackgroundAction = {
      id, guestId: entry.guest.id, item, isActive, complete,
      takeMessage: () => {
        if (sent || !isActive()) return null;
        sent = true;
        return { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'action', id, payload: item };
      },
    };
    useGuestActionHostStore.setState((state) => ({ requests: [...state.requests, request] }));
  });
};

export const runGuestAction = async (
  entry: GuestActionEntry,
  item: GuestActionItem,
  t: (key: I18nKey, params?: I18nParams) => string,
  runtimeKey = getRuntimeKey(),
  chatScope?: ChatGuestScope | null,
): Promise<void> => {
  if (!isCurrentAction(entry, item, runtimeKey, chatScope)) return;
  if (entry.nodeId && item.directory) {
    const mode = machinePluginMode(entry.nodeId, entry.guest.id);
    const payload = { ...item, directory: machinePathOf(item.directory) };
    if (payload.kind === 'file' || payload.kind === 'diff') {
      const pathNode = nodeIdOfLocation(payload.path);
      if (pathNode && pathNode !== entry.nodeId) return;
      if (pathNode) payload.path = machinePathOf(payload.path);
    }
    if (entry.action.mode !== 'background') {
      const visibleDirectory = resolveEffectiveDirectory() ?? item.directory;
      const targetSessionId = 'sessionId' in item ? item.sessionId : chatScope?.sessionId ?? null;
      const opened = openGuestSurface({
        mode, directory: visibleDirectory, supported: true, targetDirectory: item.directory,
        targetSessionId, owner: guestPanelItemOwner(entry.guest, item.directory),
      });
      if (opened.ok) useGuestItemStore.getState().setPendingItem(pluginIdFromMode(mode), payload, guestPanelItemOwner(entry.guest, item.directory));
      return;
    }
    const reply = await invokeMachineGuest(entry.nodeId, entry.guest.id, { type: 'action', payload }, chatScope);
    if (reply?.type !== 'action-result' || !reply.payload.ok) toast.error(t('contextPanel.plugin.actionFailed', { name: entry.guest.name, action: entry.action.label }));
    return;
  }
  if (entry.action.mode !== 'background') {
    const visibleDirectory = resolveEffectiveDirectory() ?? item.directory;
    const owner = guestPanelItemOwner(entry.guest, item.directory);
    const targetSessionId = 'sessionId' in item ? item.sessionId : chatScope?.sessionId ?? null;
    openGuestWithItem(entry.guest, item, visibleDirectory, { targetDirectory: item.directory, targetSessionId, owner });
    return;
  }
  const running = JSON.stringify([runtimeKey, entry.guest.id, entry.action.id, { ...item, messages: undefined, text: undefined }]);
  if (runningActions.has(running)) return;
  runningActions.add(running);
  const toastId = generateUuid();
  let toastShown = false;
  const slow = setTimeout(() => {
    toastShown = true;
    toast.loading(t('contextPanel.plugin.actionRunning', { action: entry.action.label }), { id: toastId });
  }, ACTION_FEEDBACK_DELAY_MS);
  const outcome = await runBackgroundAction(entry, structuredClone(item), runtimeKey, chatScope);
  runningActions.delete(running);
  clearTimeout(slow);
  if (toastShown) toast.dismiss(toastId);
  if (outcome.ok || getRuntimeKey() !== runtimeKey) return;
  toast.error(t('contextPanel.plugin.actionFailed', { name: entry.guest.name, action: entry.action.label }), {
    description: 'error' in outcome ? outcome.error : t('chat.chatInput.toast.guestCommandUnavailable', { name: entry.guest.name }),
  });
};
