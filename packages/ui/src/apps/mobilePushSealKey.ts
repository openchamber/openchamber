import { Capacitor, registerPlugin } from '@capacitor/core';
import { z } from 'zod';

const pushSealPublicJwkSchema = z.object({
  kty: z.literal('EC'),
  crv: z.literal('P-256'),
  x: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  y: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});

export type PushSealPublicJwk = z.infer<typeof pushSealPublicJwkSchema>;

const deviceIdsSchema = z.array(z.string().min(1));

declare global {
  interface Window {
    __OPENCHAMBER_PUSH_SEAL_JWK__?: string;
  }
}

interface PushKeyPlugin {
  sealPublicJwk(): Promise<{ jwk: unknown }>;
  setSealDeviceIds(options: { deviceIds: string[] }): Promise<void>;
}

interface PushSealDevicesPlugin {
  set(options: { deviceIds: string[] }): Promise<void>;
}

const PushKey = registerPlugin<PushKeyPlugin>('PushKey');
const PushSealDevices = registerPlugin<PushSealDevicesPlugin>('PushSealDevices');

const toPublicJwk = (value: unknown): PushSealPublicJwk | null => {
  const parsed = pushSealPublicJwkSchema.safeParse(value);
  if (!parsed.success) return null;
  const { kty, crv, x, y } = parsed.data;
  return { kty, crv, x, y };
};

const parseInjectedJwk = (text: string | undefined): PushSealPublicJwk | null => {
  if (!text) return null;
  try {
    return toPublicJwk(JSON.parse(text));
  } catch {
    return null;
  }
};

export const readPushSealPublicJwk = async (): Promise<PushSealPublicJwk | null> => {
  const platform = Capacitor.getPlatform();
  if (platform === 'ios') return parseInjectedJwk(window.__OPENCHAMBER_PUSH_SEAL_JWK__);
  if (platform !== 'android') return null;
  const result = await PushKey.sealPublicJwk().catch(() => null);
  return result ? toPublicJwk(result.jwk) : null;
};

export const writePushSealDeviceIds = async (ids: string[]): Promise<void> => {
  const deviceIds = [...new Set(deviceIdsSchema.parse(ids))];
  const platform = Capacitor.getPlatform();
  if (platform === 'ios') await PushSealDevices.set({ deviceIds });
  else if (platform === 'android') await PushKey.setSealDeviceIds({ deviceIds });
};
