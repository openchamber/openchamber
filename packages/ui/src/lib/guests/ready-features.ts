import type { GuestHostSurface, HostReadyContext } from '@openchamber/sdk';

import { isVSCodeRuntime } from '@/lib/desktop';
import { canCaptureGuestMicrophone } from '@/lib/guests/microphone';
import { isMiniChatWindow } from '@/lib/miniChatWindow';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';

export const canUseGuestPageDirtyGuard = (args: {
  surface: GuestHostSurface;
  headless: boolean;
  isPopover: boolean;
}): boolean => (
  args.surface === 'page' && !args.headless && !args.isPopover && !isVSCodeRuntime()
);

export const canOpenGuestSessionBeside = (): boolean => (
  !isVSCodeRuntime() && !isMobileSurfaceRuntime() && !isMiniChatWindow()
);

export const buildGuestReadyFeatures = (args: {
  surface: GuestHostSurface;
  headless: boolean;
  isPopover: boolean;
  hasStorageId: boolean;
  hasStatusControls: boolean;
  hasStatusSummary?: boolean;
}): NonNullable<HostReadyContext['features']> => {
  const features: NonNullable<HostReadyContext['features']> = {
    openSessionAnchor: true,
    serviceBytes: true,
    urlSchemes: true,
  };
  if (canOpenGuestSessionBeside()) features.openSessionSide = true;
  if (args.hasStorageId && globalThis.indexedDB) features.deviceStorage = true;
  if (args.surface === 'status' && args.hasStatusControls) features.statusControls = true;
  if (args.surface === 'status' && !args.headless && !args.isPopover && !isVSCodeRuntime() && args.hasStatusSummary) {
    features.statusSummary = true;
  }
  if (!args.isPopover && !args.headless && !isVSCodeRuntime()
    && (args.surface === 'panel' || args.surface === 'page' || args.surface === 'status')) {
    features.popovers = true;
  }
  if (canUseGuestPageDirtyGuard(args)) features.pageDirtyGuard = true;
  if (!args.headless) features.lateGenerateResults = true;
  if (!args.headless && canCaptureGuestMicrophone()) features.microphone = true;
  if (!isVSCodeRuntime()) {
    features.notify = true;
    features.opencodePluginOptions = true;
    features.sessionLinks = true;
    if (!args.isPopover && !args.headless) features.modelPicker = true;
  }
  return features;
};
