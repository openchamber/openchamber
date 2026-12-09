import { registerPlugin } from '@capacitor/core';

import { getClientPlatform } from '@/lib/platform';

interface CameraCapturesPlugin {
  release(): Promise<void>;
}

const CameraCaptures = registerPlugin<CameraCapturesPlugin>('CameraCaptures');

export const releaseNativeCameraCaptures = (): void => {
  if (getClientPlatform() !== 'android') return;
  void CameraCaptures.release().catch(() => {});
};
