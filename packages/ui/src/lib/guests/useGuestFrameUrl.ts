import React from 'react';

import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { FRAME_LOAD_TIMEOUT_MS, resolveGuestFrameUrl, type GuestFrameUrl } from './frame-url';
import { useGuestOauthStore } from './oauth-store';

type GuestFrameOptions = {
  reuseDocument?: boolean;
  requiresSettings?: boolean;
  guestId: string;
  entry: string | null;
  instanceKey: string;
  enabled: boolean;
  origins: readonly string[];
};


type FrameState =
  | { key: string; status: 'loading' | 'error' }
  | { key: string; status: 'ready'; source: GuestFrameUrl };

export const useGuestFrameUrl = ({ guestId, entry, instanceKey, enabled, origins, reuseDocument = false, requiresSettings = false }: GuestFrameOptions) => {
  const originsRef = React.useRef(origins);
  originsRef.current = origins;
  const requiresSettingsRef = React.useRef(requiresSettings);
  requiresSettingsRef.current = requiresSettings;
  const [state, setState] = React.useState<FrameState | null>(null);
  const [reloadGeneration, setReloadGeneration] = React.useState(0);
  const recoveryAttempted = React.useRef(false);
  const [runtimeKey, setRuntimeKey] = React.useState(getRuntimeKey);
  const key = JSON.stringify([runtimeKey, guestId, entry, instanceKey, enabled]);

  React.useEffect(() => subscribeRuntimeEndpointChanged((detail) => {
    setRuntimeKey(detail.runtimeKey);
  }), []);

  React.useEffect(() => {
    recoveryAttempted.current = false;
  }, [key]);

  React.useEffect(() => {
    setState({ key, status: 'loading' });
    if (!entry || !enabled) return;
    let cancelled = false;
    const abort = new AbortController();
    const deadline = setTimeout(() => {
      if (cancelled) return;
      cancelled = true;
      abort.abort();
      setState({ key, status: 'error' });
    }, FRAME_LOAD_TIMEOUT_MS);
    void Promise.all([
      resolveGuestFrameUrl(guestId, entry, abort.signal, originsRef.current, reuseDocument ? key : undefined),
      requiresSettingsRef.current ? useGuestOauthStore.getState().refresh(guestId) : true,
    ])
      .then(([source, settings]) => {
        if (!cancelled) setState(settings ? { key, status: 'ready', source } : { key, status: 'error' });
      })
      .catch(() => {
        if (!cancelled) setState({ key, status: 'error' });
      })
      .finally(() => clearTimeout(deadline));
    return () => { cancelled = true; clearTimeout(deadline); abort.abort(); };
  }, [enabled, entry, guestId, key, reloadGeneration, reuseDocument]);

  const current = state?.key === key && state.status === 'ready' ? state.source : null;
  const recoverExpiredNavigation = (): boolean => {
    if (!current) return true;
    if (current.kind === 'document') return false;
    if (Date.now() < current.expiresAt) return false;
    if (!recoveryAttempted.current) {
      setState({ key, status: 'loading' });
      recoveryAttempted.current = true;
      setReloadGeneration((generation) => generation + 1);
    } else {
      setState({ key, status: 'error' });
    }
    return true;
  };

  const acknowledgeHandshake = React.useCallback(() => {
    recoveryAttempted.current = false;
  }, []);

  const retry = React.useCallback(() => setReloadGeneration((generation) => generation + 1), []);

  return {
    retry,
    src: current?.kind === 'url' ? current.url : '',
    srcDoc: current?.kind === 'document' ? current.html : undefined,
    status: state?.key === key ? state.status : 'loading',
    recoverExpiredNavigation,
    acknowledgeHandshake,
  };
};
