import React from 'react';
import type {
  GuestOpenCodePluginOptionsUpdate,
  OpenCodePluginOptionsObject,
} from '@openchamber/sdk';

import { toast } from '@/components/ui';
import {
  loadGuestOpenCodePluginOptions,
  updateGuestOpenCodePluginOptions,
  type PluginSecretStorage,
} from '@/lib/guests/opencode-plugin';
import type { OpenCodePluginDeliveryState } from '@/lib/guests/types';
import { useI18n } from '@/lib/i18n';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { reportSettingsSaveState } from '@/lib/persistence';

type GuestOpenCodePluginOptionsState = {
  status: 'loading' | 'ready' | 'error';
  options: OpenCodePluginOptionsObject;
  secretsSet: string[];
  unreadableSecrets: string[];
  secretStorage: PluginSecretStorage | undefined;
  delivery: OpenCodePluginDeliveryState | null;
  saving: boolean;
  saveUpdate: (update: GuestOpenCodePluginOptionsUpdate) => Promise<boolean>;
};

export const useGuestOpenCodePluginOptions = (
  guestId: string,
  enabled: boolean,
): GuestOpenCodePluginOptionsState => {
  const { t } = useI18n();
  const [status, setStatus] = React.useState<'loading' | 'ready' | 'error'>(enabled ? 'loading' : 'ready');
  const [options, setOptions] = React.useState<OpenCodePluginOptionsObject>({});
  const [secretsSet, setSecretsSet] = React.useState<string[]>([]);
  const [unreadableSecrets, setUnreadableSecrets] = React.useState<string[]>([]);
  const [secretStorage, setSecretStorage] = React.useState<PluginSecretStorage>();
  const [delivery, setDelivery] = React.useState<OpenCodePluginDeliveryState | null>(null);
  const [pendingSaves, setPendingSaves] = React.useState(0);

  const versionRef = React.useRef(0);
  const mountedRef = React.useRef(true);
  const saveChainRef = React.useRef<Promise<unknown>>(Promise.resolve());
  const translateRef = React.useRef(t);
  translateRef.current = t;

  const refresh = React.useCallback(async () => {
    if (!enabled) return;
    const ticket = (versionRef.current += 1);
    const result = await loadGuestOpenCodePluginOptions(guestId);
    if (!mountedRef.current || versionRef.current !== ticket) return;
    if (!result.ok) {
      setStatus('error');
      return;
    }
    setOptions(result.data.options);
    setSecretsSet(result.data.secretsSet);
    setUnreadableSecrets(result.data.unreadableSecrets ?? []);
    setSecretStorage(result.data.secretStorage);
    setDelivery(result.data.delivery);
    setStatus('ready');
  }, [enabled, guestId]);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  React.useEffect(() => {
    if (!enabled) {
      setStatus('ready');
      setOptions({});
      setSecretsSet([]);
      setUnreadableSecrets([]);
      setSecretStorage(undefined);
      setDelivery(null);
      return;
    }
    setStatus('loading');
    void refresh();
    return subscribeOpenchamberEvents((event) => {
      if (event.type === 'guests-changed' || event.type === 'event-stream-ready'
        || (event.type === 'guest-plugin-options-changed' && event.guestId === guestId)) {
        void refresh();
      }
    });
  }, [enabled, guestId, refresh]);

  const saveUpdate = React.useCallback((update: GuestOpenCodePluginOptionsUpdate): Promise<boolean> => {
    if (!enabled) return Promise.resolve(false);
    const run = async (): Promise<boolean> => {
      setPendingSaves((count) => count + 1);
      reportSettingsSaveState('saving');
      const ticket = (versionRef.current += 1);
      try {
        const result = await updateGuestOpenCodePluginOptions(guestId, update);
        if (!result.ok) {
          reportSettingsSaveState('error');
          if (result.storageFailed) {
            toast.error(translateRef.current('settings.extensions.opencodePlugin.options.storageFailed'));
            if (mountedRef.current) void refresh();
            return false;
          }
          toast.error(
            result.message
              ? translateRef.current('settings.extensions.opencodePlugin.options.saveFailedReason', { reason: result.message })
              : translateRef.current('settings.extensions.opencodePlugin.options.saveFailed'),
          );
          return false;
        }
        if (mountedRef.current && versionRef.current === ticket) {
          setOptions(result.data.options);
          setSecretsSet(result.data.secretsSet);
          setUnreadableSecrets(result.data.unreadableSecrets ?? []);
          setSecretStorage(result.data.secretStorage);
          setDelivery(result.data.delivery);
          setStatus('ready');
        }
        reportSettingsSaveState('saved');
        return true;
      } finally {
        if (mountedRef.current) {
          setPendingSaves((count) => Math.max(0, count - 1));
        }
      }
    };
    const next = saveChainRef.current.catch(() => undefined).then(run);
    saveChainRef.current = next;
    return next;
  }, [enabled, guestId, refresh]);

  return {
    status,
    options,
    secretsSet,
    unreadableSecrets,
    secretStorage,
    delivery,
    saving: pendingSaves > 0,
    saveUpdate,
  };
};
