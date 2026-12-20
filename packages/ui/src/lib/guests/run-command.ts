import { GUEST_REQUEST_TIMEOUT_MS } from '@openchamber/sdk';
import { create } from 'zustand';

import type { GuestCommandRoute } from './commands.ts';
import { machineOfScope, useGuestScopeStore } from './folders.ts';
import { invokeMachineGuest } from './machine-invocation';
import { machineGuestChatPermissions } from './machine-client';
import { machineGuestOfMode } from './machine-store';
import { chatGuestScopeIsCurrent, type ChatGuestScope } from './machine-scope-context';
import { machinePluginMode, pluginIdFromMode } from '@/lib/surfaces/modes';
import { isLinkableUrl } from './host-bridge';
import { getGuestResolver, waitForGuestResolver, type GuestResolveOutcome } from './resolve.ts';

type GuestResolveHostState = {
  guestId: string | null;
  mount: (guestId: string) => void;
  unmount: (guestId: string) => void;
};

export const useGuestResolveHostStore = create<GuestResolveHostState>((set, get) => ({
  guestId: null,
  mount: (guestId) => set({ guestId }),
  unmount: (guestId) => {
    if (get().guestId === guestId) set({ guestId: null });
  },
}));

export const runGuestCommand = async (route: GuestCommandRoute, chatScope?: ChatGuestScope | null): Promise<GuestResolveOutcome> => {
  const { nodeId, guestId, command } = route.entry;
  if (nodeId) {
    const mode = machinePluginMode(nodeId, guestId);
    const origin = machineGuestOfMode(mode);
    if (!origin?.commands?.some((entry) => entry.name === command.name)) return { ok: false, reason: 'unavailable' };
    const reply = await invokeMachineGuest(nodeId, guestId, { type: 'resolve', payload: { command: command.name, args: route.args } }, chatScope);
    if (reply?.type !== 'resolve-result' || machineGuestOfMode(mode) !== origin) return { ok: false, reason: 'unavailable' };
    if ('error' in reply.payload) return { ok: false, reason: 'error', message: reply.payload.error };
    const item = reply.payload.item;
    if (!item) return { ok: true, item: null };
    const permissions = await machineGuestChatPermissions(nodeId).catch(() => null);
    const decision = permissions?.[guestId];
    if (!decision?.allowed || decision.storageId !== origin.storageId || !isLinkableUrl(item.url) || machineGuestOfMode(mode) !== origin) return { ok: false, reason: 'unavailable' };
    return { ok: true, item: { ...item, providerId: pluginIdFromMode(mode) } };
  }
  if (chatScope && !chatGuestScopeIsCurrent(chatScope)) return { ok: false, reason: 'unavailable' };
  const sameChat = () => !chatScope || chatGuestScopeIsCurrent(chatScope);
  const inMachineChat = () => {
    if (chatScope) return !chatGuestScopeIsCurrent(chatScope) || chatScope.nodeId !== null || machineOfScope(chatScope.paths) !== null;
    return machineOfScope(useGuestScopeStore.getState().paths) !== null;
  };
  if (inMachineChat() || !sameChat()) return { ok: false, reason: 'unavailable' };
  let resolver = getGuestResolver(guestId);
  let mounted = false;
  if (!resolver) {
    useGuestResolveHostStore.getState().mount(guestId);
    mounted = true;
    resolver = await waitForGuestResolver(guestId, GUEST_REQUEST_TIMEOUT_MS);
  }
  try {
    if (!resolver || inMachineChat() || !sameChat()) {
      return { ok: false, reason: 'unavailable' };
    }
    return await resolver({ command: route.entry.command.name, args: route.args });
  } finally {
    if (mounted) useGuestResolveHostStore.getState().unmount(guestId);
  }
};
