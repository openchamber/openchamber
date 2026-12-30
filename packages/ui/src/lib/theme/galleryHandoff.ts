import { toBase64Url } from '@openchamber/account-core';
import { z } from 'zod';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { fetchBypassingRuntimeBridge } from '@/lib/runtime-fetch';
import { readEnterpriseModeNow } from '@/stores/useEnterprisePolicyStore';
import { downloadThemePackage } from './themePackage';

const HANDOFF_URL = 'https://api.openchamber.dev/v1/gallery/handoff';
const GALLERY_URL = 'https://openchamber.dev/themes/';
const HANDOFF_LIFETIME_MS = 15 * 60 * 1000;
const IV_BYTES = 12;

export type GalleryHandoffErrorCode = 'policy' | 'insecure' | 'read' | 'connection' | 'size' | 'busy' | 'upload';

export class GalleryHandoffError extends Error {
  constructor(public readonly code: GalleryHandoffErrorCode) {
    super(code);
    this.name = 'GalleryHandoffError';
  }
}

export interface GalleryHandoff {
  secretUrl: string;
  expiresAt: number;
}

const handoffResponse = z.object({ id: z.uuid() });

const uploadErrorCode = (status: number): GalleryHandoffErrorCode => {
  if (status === 413) return 'size';
  if (status === 429) return 'busy';
  return 'upload';
};

async function encryptPackage(bytes: ArrayBuffer) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
  const rawKey = new Uint8Array(await crypto.subtle.exportKey('raw', key));
  return { ciphertext, key: toBase64Url(rawKey), iv: toBase64Url(iv) };
}

async function uploadCiphertext(ciphertext: ArrayBuffer, signal: AbortSignal): Promise<string> {
  let response: Response;
  try {
    response = await fetchBypassingRuntimeBridge(HANDOFF_URL, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: ciphertext,
      signal,
    });
  } catch {
    signal.throwIfAborted();
    throw new GalleryHandoffError('upload');
  }
  if (!response.ok) throw new GalleryHandoffError(uploadErrorCode(response.status));
  const parsed = handoffResponse.safeParse(await response.json().catch(() => null));
  signal.throwIfAborted();
  if (!parsed.success) throw new GalleryHandoffError('upload');
  return parsed.data.id;
}

export async function createGalleryHandoff(themeId: string, signal: AbortSignal): Promise<GalleryHandoff> {
  if (!globalThis.crypto?.subtle) throw new GalleryHandoffError('insecure');
  const isCurrent = captureRuntimeInstance();
  const enterpriseMode = await readEnterpriseModeNow();
  signal.throwIfAborted();
  if (!isCurrent()) throw new GalleryHandoffError('connection');
  if (enterpriseMode === null) throw new GalleryHandoffError('read');
  if (enterpriseMode) throw new GalleryHandoffError('policy');

  let bytes: ArrayBuffer;
  try {
    bytes = await (await downloadThemePackage(themeId)).arrayBuffer();
  } catch {
    signal.throwIfAborted();
    throw new GalleryHandoffError(isCurrent() ? 'read' : 'connection');
  }
  const encrypted = await encryptPackage(bytes);
  signal.throwIfAborted();
  if (!isCurrent()) throw new GalleryHandoffError('connection');

  const startedAt = Date.now();
  const id = await uploadCiphertext(encrypted.ciphertext, signal);
  return {
    secretUrl: `${GALLERY_URL}#draft=${id}.${encrypted.key}.${encrypted.iv}`,
    expiresAt: startedAt + HANDOFF_LIFETIME_MS,
  };
}
