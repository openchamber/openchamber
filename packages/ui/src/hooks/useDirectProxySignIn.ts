import React from 'react';

import { redactSensitiveUrl } from '@/lib/desktopHosts';
import {
  directProxyHostState,
  rememberDirectProxyIdentity,
  setDirectProxySignIn,
  startDirectProxySignIn,
  subscribeDirectProxyLogin,
  type DirectProxyHostState,
  type DirectProxyLoginResult,
} from '@/lib/direct-proxy-sign-in';

export type DirectProxyPanelState =
  | { kind: 'loading' }
  | { kind: 'hidden' }
  | { kind: 'needs-sign-in'; note?: 'not-completed' | 'timed-out' | 'turned-off' }
  | { kind: 'waiting' }
  | { kind: 'checking' }
  | { kind: 'confirm'; serverId: string }
  | { kind: 'signed-in' }
  | { kind: 'openchamber-sign-in' }
  | { kind: 'expired' }
  | { kind: 'identity-changed' }
  | { kind: 'unreachable' }
  | { kind: 'not-openchamber' };

type UseDirectProxySignInOptions = {
  hostId?: string;
  hostUrl?: string;
};

export function useDirectProxySignIn({ hostId, hostUrl }: UseDirectProxySignInOptions) {
  const [hostState, setHostState] = React.useState<DirectProxyHostState | null>(null);
  const [panel, setPanel] = React.useState<DirectProxyPanelState>({ kind: 'loading' });
  const hostRef = React.useRef<DirectProxyHostState | null>(null);
  const sectionRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    hostRef.current = null;
    setHostState(null);
    setPanel({ kind: 'loading' });
    if (!hostId || !hostUrl) {
      setPanel({ kind: 'hidden' });
      return () => { cancelled = true; };
    }
    void (async () => {
      const next = await directProxyHostState(hostId).catch(() => null);
      if (cancelled) return;
      if (!next) {
        setPanel({ kind: 'hidden' });
        return;
      }
      hostRef.current = next;
      setHostState(next);
      setPanel(next.active ? { kind: 'expired' } : { kind: 'needs-sign-in' });
    })();
    return () => { cancelled = true; };
  }, [hostId, hostUrl]);

  const handleLoginResult = React.useCallback((result: DirectProxyLoginResult) => {
    const current = hostRef.current;
    switch (result.status) {
      case 'discovered':
        setPanel(result.serverId ? { kind: 'confirm', serverId: result.serverId } : { kind: 'not-openchamber' });
        return;
      case 'verified': {
        const hasOpenChamberCredential = Boolean(current?.host.clientToken || current?.host.requestHeaders);
        setPanel(hasOpenChamberCredential ? { kind: 'signed-in' } : { kind: 'openchamber-sign-in' });
        return;
      }
      case 'identity-mismatch':
        setPanel({ kind: 'identity-changed' });
        return;
      case 'wrong-service':
        setPanel({ kind: 'not-openchamber' });
        return;
      case 'unavailable':
      case 'identity-unavailable':
        setPanel({ kind: 'unreachable' });
        return;
      case 'removed':
      case 'retired':
        setPanel({ kind: 'hidden' });
        return;
      case 'timeout':
        setPanel(current?.active ? { kind: 'expired' } : { kind: 'needs-sign-in', note: 'timed-out' });
        return;
      case 'not-authenticated':
        setPanel(current?.active ? { kind: 'expired' } : { kind: 'needs-sign-in', note: 'not-completed' });
        return;
      default:
        setPanel({ kind: 'needs-sign-in' });
    }
  }, []);

  React.useEffect(() => {
    if (!hostId || hostState?.supported !== true) return;
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    void subscribeDirectProxyLogin(hostId, handleLoginResult).then((stop) => {
      if (cancelled) stop();
      else unlisten = stop;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [handleLoginResult, hostId, hostState?.supported]);

  React.useEffect(() => {
    if (panel.kind !== 'confirm') return;
    sectionRef.current?.querySelector<HTMLButtonElement>('[data-confirm-action]')?.focus();
  }, [panel.kind]);

  const signIn = React.useCallback(async () => {
    const current = hostRef.current;
    if (!current) return;
    setPanel({ kind: 'waiting' });
    if (current.host.serverId) {
      if (!await setDirectProxySignIn(current.host.id, true)) {
        setPanel({ kind: 'needs-sign-in' });
        return;
      }
    }
    if (!await startDirectProxySignIn(current.host.id)) {
      setPanel({ kind: 'unreachable' });
    }
  }, []);

  const confirmIdentity = React.useCallback(async () => {
    if (panel.kind !== 'confirm') return;
    const current = hostRef.current;
    if (!current) return;
    setPanel({ kind: 'checking' });
    const remembered = await rememberDirectProxyIdentity(current.host, panel.serverId).catch(() => null);
    if (!remembered) {
      setPanel({ kind: 'unreachable' });
      return;
    }
    const next = { ...current, host: remembered };
    hostRef.current = next;
    setHostState(next);
    if (!await setDirectProxySignIn(remembered.id, true)) {
      setPanel({ kind: 'needs-sign-in' });
      return;
    }
    if (!await startDirectProxySignIn(remembered.id)) {
      setPanel({ kind: 'unreachable' });
    }
  }, [panel]);

  const cancelConfirm = React.useCallback(() => setPanel({ kind: 'needs-sign-in' }), []);

  const turnOff = React.useCallback(async () => {
    const current = hostRef.current;
    if (!current) return;
    if (!await setDirectProxySignIn(current.host.id, false)) {
      setPanel({ kind: 'unreachable' });
      return;
    }
    const next = { ...current, active: false };
    hostRef.current = next;
    setHostState(next);
    setPanel({ kind: 'needs-sign-in', note: 'turned-off' });
  }, []);

  const address = hostState ? redactSensitiveUrl(hostState.host.apiUrl || hostState.host.url) : '';
  const busy = panel.kind === 'waiting' || panel.kind === 'checking';
  const problem = panel.kind === 'identity-changed';
  const note = panel.kind === 'needs-sign-in' ? panel.note : undefined;
  const canTurnOff = hostState?.active === true && !busy;

  return {
    panel,
    address,
    busy,
    problem,
    note,
    canTurnOff,
    sectionRef,
    signIn,
    confirmIdentity,
    cancelConfirm,
    turnOff,
  };
}
