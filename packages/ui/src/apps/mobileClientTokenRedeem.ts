import type { ConnectProof } from '@openchamber/account-core';
import { z } from 'zod';

import { machineRefusalOf, type MachineRefusal } from '@/lib/account/machines';
import type { RelayTunnelClient } from '@/lib/relay/tunnel-client';

import { RELAY_CONNECT_TIMEOUT_MS, logMobileConnectEvent, requestWithTimeout } from './mobileConnectionRequests';
import { fetchThroughRelayOnce } from './mobileRelayFetch';

type ClientTokenRedeemTransport =
  | { kind: 'direct'; url: string }
  | { kind: 'relay'; tunnel: RelayTunnelClient };

export type ClientTokenRedeemBody = {
  pairingId?: string;
  secret?: string;
  grant?: string;
  proof?: ConnectProof;
  clientLabel: string;
  clientKind: 'mobile';
  deviceName: string;
  devicePlatform?: string;
  dedupeKey: string;
  usesRelay?: boolean;
};

type ClientTokenRedeemResult =
  | { status: 'ok'; clientToken: string; serverLabel: string }
  | { status: 'failed'; httpStatus: number | null; refusal: MachineRefusal | null };

const redeemAnswerSchema = z.object({
  clientToken: z.string().trim().min(1),
  server: z.object({ label: z.string().catch('') }).nullish().catch(null),
});

export const ACCOUNT_GRANT_REDEEM_PATH = '/api/client-auth/account-grant/redeem';

export const redeemClientToken = async (
  transport: ClientTokenRedeemTransport,
  path: string,
  body: ClientTokenRedeemBody,
): Promise<ClientTokenRedeemResult> => {
  const init = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  };
  const redeem = transport.kind === 'relay'
    ? await fetchThroughRelayOnce(transport.tunnel, path, init, RELAY_CONNECT_TIMEOUT_MS)
    : { response: await requestWithTimeout(`${transport.url}${path}`, path === ACCOUNT_GRANT_REDEEM_PATH ? { ...init, redirect: 'error' } : init), failure: null };
  const response = redeem.response;
  logMobileConnectEvent('redeem', { path, transport: transport.kind, ok: response?.ok === true, status: response?.status ?? null, error: redeem.failure });
  if (!response) return { status: 'failed', httpStatus: null, refusal: null };
  if (!response.ok) {
    const refusal = response.status === 403 ? machineRefusalOf(await response.json().catch(() => null)) : null;
    return { status: 'failed', httpStatus: response.status, refusal };
  }
  const answer = redeemAnswerSchema.safeParse(await response.json().catch(() => null));
  if (!answer.success) return { status: 'failed', httpStatus: response.status, refusal: null };
  return { status: 'ok', clientToken: answer.data.clientToken, serverLabel: answer.data.server?.label ?? '' };
};
