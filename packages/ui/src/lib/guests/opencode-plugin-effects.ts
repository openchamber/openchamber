import type { HostMessage, OpenCodePluginOptionsResult } from '@openchamber/sdk';

import { guestMay, isGuestActive, NOT_GRANTED_MESSAGE } from './capabilities';
import { buildOpenCodePluginOptionsMessage, type answerGuestMessage } from './host-bridge';
import { loadGuestOpenCodePluginOptions, updateGuestOpenCodePluginOptions } from './opencode-plugin';
import type { InstalledGuest } from './types';

type OpenCodePluginEffects = Pick<
  Parameters<typeof answerGuestMessage>[1],
  'getOpenCodePluginOptions' | 'setOpenCodePluginOptions'
>;

type OpenCodePluginFrame = {
  guestId: string;
  currentGuest: () => InstalledGuest | null;
};

type OpenCodePluginPushTarget = OpenCodePluginFrame & {
  canDeliver: () => boolean;
  postToGuest: (message: HostMessage) => void;
};

const DISABLED_MESSAGE = 'This extension is disabled in Settings → Extensions.';

export const pushGuestOpenCodePluginOptions = ({
  guestId,
  currentGuest,
  canDeliver,
  postToGuest,
}: OpenCodePluginPushTarget): void => {
  const active = currentGuest();
  if (!active?.opencodePlugin || !guestMay(active, 'opencodePlugin')) return;
  void loadGuestOpenCodePluginOptions(guestId).then((result) => {
    if (!result.ok || !canDeliver()) return;
    postToGuest(buildOpenCodePluginOptionsMessage({
      options: result.data.options,
      secretsSet: result.data.secretsSet,
    }));
  });
};

export const guestOpenCodePluginEffects = ({
  guestId,
  currentGuest,
}: OpenCodePluginFrame): OpenCodePluginEffects => ({
  getOpenCodePluginOptions: async () => {
    const active = currentGuest();
    if (!active || !isGuestActive(active)) {
      return { ok: false, code: 'DISABLED', message: DISABLED_MESSAGE };
    }
    if (!active.opencodePlugin || !guestMay(active, 'opencodePlugin')) {
      return { ok: false, code: 'NOT_GRANTED', message: NOT_GRANTED_MESSAGE };
    }
    const result = await loadGuestOpenCodePluginOptions(guestId);
    if (!result.ok) return result;
    return {
      ok: true,
      result: {
        kind: 'opencode-plugin-options',
        options: result.data.options,
        secretsSet: result.data.secretsSet,
      },
    };
  },
  setOpenCodePluginOptions: async (update) => {
    const active = currentGuest();
    if (!active || !isGuestActive(active)) {
      return { ok: false, code: 'DISABLED', message: DISABLED_MESSAGE };
    }
    if (!active.opencodePlugin || !guestMay(active, 'opencodePlugin')) {
      return { ok: false, code: 'NOT_GRANTED', message: NOT_GRANTED_MESSAGE };
    }
    const result = await updateGuestOpenCodePluginOptions(guestId, update);
    if (!result.ok) return result;
    const payload: OpenCodePluginOptionsResult = {
      kind: 'opencode-plugin-options',
      options: result.data.options,
      secretsSet: result.data.secretsSet,
    };
    if (result.data.applied !== undefined) {
      payload.applied = result.data.applied;
    }
    return { ok: true, result: payload };
  },
});
