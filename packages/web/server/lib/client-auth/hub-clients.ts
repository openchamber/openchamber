import { z } from 'zod';

import { CLIENT_POLICY_REFUSAL } from './client-policy.js';

export const HUB_CLIENT_KIND = 'hub';

export const isPersonAccountDeviceKind = (kind: string | null) =>
  kind === 'desktop' || kind === 'mobile' || kind === 'browser';
const HUB_DEDUPE_PREFIX = 'hub:';
const SERVER_ID = /^[A-Za-z0-9_-]{16,128}$/;

export const isClientKindAllowed = (clientKind: string | null, dedupeKey: string | null, refusesClientKind: (kind: string) => boolean) => {
  if (clientKind && refusesClientKind(clientKind)) return false;
  const hubKey = dedupeKey?.startsWith(HUB_DEDUPE_PREFIX) === true;
  return clientKind === HUB_CLIENT_KIND ? hubKey : !hubKey;
};

export const hubServerIdOf = ({ clientKind, dedupeKey }: { clientKind: string | null; dedupeKey: string | null }) => (
  clientKind === HUB_CLIENT_KIND && dedupeKey?.startsWith(HUB_DEDUPE_PREFIX) ? dedupeKey.slice(HUB_DEDUPE_PREFIX.length) : null
);

export type HubStanding = 'allowed' | 'agents_off' | 'revoked';

export const hubStandingOf = (authenticated: { client?: { clientKind: string | null; agentsOff?: boolean }; hubServerId?: string | null } | null): HubStanding => {
  if (authenticated?.client?.clientKind !== HUB_CLIENT_KIND || !authenticated.hubServerId) return 'revoked';
  return authenticated.client.agentsOff ? 'agents_off' : 'allowed';
};

export type DedupeKeyResolution = { ok: true; dedupeKey: string | null } | { ok: false; error: string };

export const resolveClientDedupeKey = ({ clientKind, dedupeKey, hubServerId }: {
  clientKind: string | null;
  dedupeKey: string | null;
  hubServerId: string | null;
}): DedupeKeyResolution => {
  if (clientKind === HUB_CLIENT_KIND) {
    if (!hubServerId || !SERVER_ID.test(hubServerId)) return { ok: false, error: 'A hub names its own server id' };
    return { ok: true, dedupeKey: `${HUB_DEDUPE_PREFIX}${hubServerId}` };
  }
  if (dedupeKey?.startsWith(HUB_DEDUPE_PREFIX)) return { ok: false, error: 'This dedupe key belongs to a hub' };
  return { ok: true, dedupeKey };
};

export type ClientCreation =
  | { ok: true; clientKind: string | null; dedupeKey: string | null }
  | { ok: false; status: number; answer: { error: string; code?: string } };

const text = z.string().trim().min(1);
const textOf = <Value,>(value: Value) => {
  const parsed = text.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export const resolveClientCreation = <Body extends { clientKind?: unknown; dedupeKey?: unknown; hubServerId?: unknown }>(body: Body | undefined, refusesClientKind: (kind: string) => boolean): ClientCreation => {
  const clientKind = textOf(body?.clientKind);
  if (clientKind && refusesClientKind(clientKind)) {
    return { ok: false, status: 403, answer: { ...CLIENT_POLICY_REFUSAL } };
  }
  const dedupe = resolveClientDedupeKey({ clientKind, dedupeKey: textOf(body?.dedupeKey), hubServerId: textOf(body?.hubServerId) });
  return dedupe.ok ? { ok: true, clientKind, dedupeKey: dedupe.dedupeKey } : { ok: false, status: 400, answer: { error: dedupe.error } };
};
