import { computed, host, platform, windowSize } from "nsh";

const MOBILE_SURFACE_MAX_WIDTH = 768;

const nativePhone = platform.os === "ios" || platform.os === "android" || host.params.layout === "phone";

/** React's hosted surface choice (`resolveHostedSurface`): the phone shell on iOS and Android, and in a browser with a touch pointer on a phone screen or a viewport up to 768 wide. */
export const phoneSurface = computed(() => nativePhone || (platform.os === "web"
  && (platform.idiom === "phone" || (platform.idiom === "pad" && windowSize().width <= MOBILE_SURFACE_MAX_WIDTH))));
