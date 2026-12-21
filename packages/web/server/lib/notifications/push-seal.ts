import crypto from 'node:crypto';
import type { JsonValue } from './contracts.js';

const SEAL_VERSION = 'v1.';
const KEY_BYTES = 32;
const NONCE_BYTES = 12;

const PUSH_KEY_PATTERN = /^[A-Za-z0-9+/]{43}=$/;

export const parsePushKey = (value: JsonValue | undefined) => {
  const text = String(value ?? '').trim();
  if (!PUSH_KEY_PATTERN.test(text)) return null;
  return Buffer.from(text, 'base64').length === KEY_BYTES ? text : null;
};

export interface PushContent {
  title?: string | undefined;
  body?: string | undefined;
  url?: string | undefined;
  sessionId?: string | undefined;
}

const SEAL_VERSION_V2 = 'v2.';
const SEAL_INFO_V2 = Buffer.from('openchamber-push-v2', 'utf8');

export interface PushSealPublicJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
}

const openedContent = (content: PushContent) => {
  const opened: PushContent = { title: content.title ?? '', body: content.body ?? '' };
  if (content.url) opened.url = content.url;
  if (content.sessionId) opened.sessionId = content.sessionId;
  return opened;
};

export const sealPushContentV2 = (input: {
  content: PushContent;
  recipientPublicJwk: PushSealPublicJwk;
  instanceId: string;
  deviceId: string;
}) => {
  const recipient = crypto.createPublicKey({ key: { ...input.recipientPublicJwk }, format: 'jwk' });
  const ephemeral = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const shared = crypto.diffieHellman({ privateKey: ephemeral.privateKey, publicKey: recipient });
  const key = Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.alloc(0), SEAL_INFO_V2, KEY_BYTES));
  const ephemeralPoint = ephemeral.publicKey.export({ format: 'der', type: 'spki' }).subarray(-65);
  const nonce = crypto.randomBytes(NONCE_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(`${input.instanceId}.${input.deviceId}`, 'utf8'));
  const plaintext = Buffer.from(JSON.stringify(openedContent(input.content)), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return `${SEAL_VERSION_V2}${Buffer.concat([ephemeralPoint, nonce, ciphertext, cipher.getAuthTag()]).toString('base64')}`;
};

export const sealPushContent = (pushKey: string, content: PushContent) => {
  const key = Buffer.from(pushKey, 'base64');
  const nonce = crypto.randomBytes(NONCE_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  const opened: PushContent = { title: content.title ?? '', body: content.body ?? '' };
  if (content.url) opened.url = content.url;
  const plaintext = Buffer.from(JSON.stringify(opened), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return `${SEAL_VERSION}${Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]).toString('base64')}`;
};

export const openPushContent = (pushKey: string, sealed: string) => {
  if (!sealed.startsWith(SEAL_VERSION)) throw new Error('Unknown push seal version');
  const combined = Buffer.from(sealed.slice(SEAL_VERSION.length), 'base64');
  const nonce = combined.subarray(0, NONCE_BYTES);
  const tag = combined.subarray(combined.length - 16);
  const ciphertext = combined.subarray(NONCE_BYTES, combined.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(pushKey, 'base64'), nonce);
  decipher.setAuthTag(tag);
  const content: JsonValue = JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8'));
  return content;
};
