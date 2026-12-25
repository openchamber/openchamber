import { computed, platform, windowSize } from "nsh";

import { phoneSurface } from "./phone-surface";

const MOBILE_CSS_MAX_WIDTH = 1024;

export const touchType = computed(() => phoneSurface() || (platform.os === "web"
  && platform.idiom === "pad" && windowSize().width <= MOBILE_CSS_MAX_WIDTH));
