import { createCipheriv, createDecipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from 'node:crypto';
import type * as Push from '../../../contracts/lib/notifications/push-seal.js';

export const parsePushKey: typeof Push.parsePushKey = value => {
  const key = String(value ?? '').trim();
  return /^[A-Za-z0-9+/]{43}=$/.test(key) && Buffer.from(key, 'base64').length === 32 ? key : null;
};

function seal(key: Buffer, content: Push.PushContent, recipient?: { point: Buffer; aad: string }) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  if (recipient) cipher.setAAD(Buffer.from(recipient.aad));
  const payload = JSON.stringify({
    title: content.title ?? '', body: content.body ?? '', url: content.url || undefined,
    sessionId: recipient && content.sessionId || undefined,
  });
  const bytes = [nonce, cipher.update(payload), cipher.final(), cipher.getAuthTag()];
  return (recipient ? 'v2.' : 'v1.') + Buffer.concat(recipient ? [recipient.point, ...bytes] : bytes).toString('base64');
}

export const sealPushContent: typeof Push.sealPushContent = (key, content) => seal(Buffer.from(key, 'base64'), content);
export const sealPushContentV2: typeof Push.sealPushContentV2 = ({ recipientPublicJwk, instanceId, deviceId, content }) => {
  const peer = createPublicKey({ format: 'jwk', key: { ...recipientPublicJwk } });
  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const secret = diffieHellman({ privateKey: pair.privateKey, publicKey: peer });
  const key = Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), 'openchamber-push-v2', 32));
  const point = pair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-65);
  return seal(key, content, { point, aad: `${instanceId}.${deviceId}` });
};

export const openPushContent: typeof Push.openPushContent = (key, sealed) => {
  if (!sealed.startsWith('v1.')) throw new Error('Unknown push seal version');
  const data = Buffer.from(sealed.slice(3), 'base64');
  const cipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'base64'), data.subarray(0, 12));
  cipher.setAuthTag(data.subarray(data.length - 16));
  return JSON.parse(Buffer.concat([cipher.update(data.subarray(12, data.length - 16)), cipher.final()]).toString());
};
