import { computed, platform, windowSize } from "nsh";

import { phoneSurface } from "../../host/phone-surface";

const TABLET_LAYOUT_MIN_SHORT_SIDE = 600;

export const dialogSheetSurface = computed(() => {
  if (!phoneSurface() || (platform.os === "ios" && platform.idiom === "pad")) return false;
  const { width, height } = windowSize();
  return Math.min(width, height) < TABLET_LAYOUT_MIN_SHORT_SIDE;
});
