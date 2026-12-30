import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { getRuntimeBearerTokenSync } from '../runtime-auth';
import { fetchThroughTunnel } from '../runtime-fetch';
import { captureRuntimeInstance } from '../runtime-switch';
import { withAbortDeadline } from '../timing/withAbortDeadline';
import { withDeadline } from '../timing/withDeadline';
import { getActiveRelayTunnel } from './runtime-tunnel';
import type { RelayTunnelClient } from './tunnel-client';

export type SideRelayRequest = { method: string; headers: Record<string, string>; body: string; directory?: string | undefined };

type OpenRelay = (token: string | undefined) => Promise<{ client: Pick<RelayTunnelClient, 'fetch'>; close: () => void }>;

export type SavedRelayRoute = { openRelay: OpenRelay | null };

export type SideRelay =
  | { kind: 'relay'; send: (path: string, request: SideRelayRequest, signal: AbortSignal, onHandedOver: () => void) => Promise<Response> }
  | { kind: 'none' }
  | { kind: 'unknown' };

export type SideRelayFailure = 'unsent' | 'unconfirmed' | 'pair-again';

export class SideRelayError extends Error {
  constructor(message: string, readonly reason: SideRelayFailure, options?: ErrorOptions) {
    super(message, options);
  }
}

let findSavedRoute: () => Promise<SavedRelayRoute | null> = async () => null;

export const provideSideRelay = (find: () => Promise<SavedRelayRoute | null>): void => {
  findSavedRoute = find;
};

const POLICY_READ_DEADLINE_MS = 8_000;

const isRelayBlocked = (): boolean => useEnterprisePolicyStore.getState().relayBlocked;

const readRelayBlocked = async (): Promise<boolean | null> => {
  const policy = await withAbortDeadline(POLICY_READ_DEADLINE_MS, (signal) => useEnterprisePolicyStore.getState().load(signal));
  if (policy) return policy.relayBlocked;
  return useEnterprisePolicyStore.getState().status === 'known' ? isRelayBlocked() : null;
};

export const findSideRelay = async (): Promise<SideRelay | null> => {
  if (getActiveRelayTunnel()) return null;
  const isSameServer = captureRuntimeInstance();
  const saved = await findSavedRoute().catch(() => null);
  if (!saved) return null;
  const { openRelay } = saved;
  if (!openRelay) return { kind: 'none' };
  const blocked = await readRelayBlocked();
  if (blocked === null) return { kind: 'unknown' };
  if (blocked) return { kind: 'none' };
  const send = async (path: string, request: SideRelayRequest, signal: AbortSignal, onHandedOver: () => void): Promise<Response> => {
    const mayStillSend = () => !signal.aborted && isSameServer() && !isRelayBlocked();
    if (!mayStillSend()) throw new Error('The connection changed before the relay was opened.');
    const token = getRuntimeBearerTokenSync() || undefined;
    const tunnel = await openRelay(token);
    try {
      if (!mayStillSend()) throw new Error('The connection changed before the request was sent.');
      onHandedOver();
      const response = await fetchThroughTunnel(tunnel.client, path, { ...request, signal }, token);
      return new Response(await response.text(), { status: response.status, headers: { 'Content-Type': response.headers.get('content-type') ?? '' } });
    } finally {
      tunnel.close();
    }
  };
  return { kind: 'relay', send };
};

export const sendOverSideRelay = async (
  relay: Extract<SideRelay, { kind: 'relay' }>,
  path: string,
  request: SideRelayRequest,
  deadlineMs: number,
): Promise<Response> => {
  const controller = new AbortController();
  let handedOver = false;
  try {
    return await withDeadline(deadlineMs, relay.send(path, request, controller.signal, () => { handedOver = true; }), 'The relay send');
  } catch (error) {
    controller.abort();
    if (handedOver) throw new SideRelayError('The relay did not confirm the request.', 'unconfirmed', { cause: error });
    if (error instanceof SideRelayError) throw error;
    throw new SideRelayError('The request was not sent over the relay.', 'unsent', { cause: error });
  } finally {
    controller.abort();
  }
};
