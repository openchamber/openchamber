import crypto from 'node:crypto';
import type { BearerRequest, RemoteClient } from './contracts.js';
import { hasRelayProvenance } from '../relay/provenance.js';

export const DESKTOP_LOCAL_CLIENT_ID = 'desktop-local';

const DESKTOP_LOCAL_TOKEN_PATTERN = /^oc_client_desktop_[A-Za-z0-9_-]{43}$/;

let trustedToken: Buffer | null = null;
let issuedAt: string | null = null;

export const createDesktopLocalClientToken = (): string => `oc_client_desktop_${crypto.randomBytes(32).toString('base64url')}`;

export const trustDesktopLocalClientToken = (token: string): void => {
  if (!DESKTOP_LOCAL_TOKEN_PATTERN.test(token)) throw new Error('Not a desktop window token');
  trustedToken = Buffer.from(token);
  issuedAt = new Date().toISOString();
};

export const desktopLocalClient = (): RemoteClient => ({
  id: DESKTOP_LOCAL_CLIENT_ID,
  label: 'Desktop window',
  createdAt: issuedAt ?? new Date(0).toISOString(),
  lastUsedAt: null,
  revokedAt: null,
  expiresAt: null,
  clientKind: 'desktop-local',
  authMethod: null,
  pairingId: null,
  deviceName: null,
  devicePlatform: null,
  deviceModel: null,
  appVersion: null,
  usesRelay: false,
  localOnly: false,
  lastTransport: 'direct',
  accountId: null,
  accountDeviceId: null,
  proofDeviceId: null,
});

export const trustedDesktopLocalClient = () => trustedToken ? desktopLocalClient() : null;

export const revokeDesktopLocalClient = () => {
  const client = trustedDesktopLocalClient();
  trustedToken = null;
  return client ? { ...client, revokedAt: new Date().toISOString() } : null;
};

const isLoopbackPeer = (address: string | null | undefined) => {
  const peer = (address ?? '').trim().toLowerCase();
  const unmapped = peer.startsWith('::ffff:') && peer.includes('.') ? peer.slice(7) : peer;
  return unmapped === '::1' || unmapped.startsWith('127.');
};

export const isDesktopLocalClientRequest = (token: string, req: BearerRequest | null | undefined): boolean => {
  if (!trustedToken || !req || hasRelayProvenance(req) || !isLoopbackPeer(req.socket?.remoteAddress)) return false;
  const candidate = Buffer.from(token);
  return candidate.length === trustedToken.length && crypto.timingSafeEqual(candidate, trustedToken);
};
