import type { HostDevice } from "@openchamber/sdk";
import { computed, keyboardFrame, platform, safeAreaInsets, windowSize } from "nsh";

const NO_INSETS: HostDevice["insets"] = { top: 0, right: 0, bottom: 0, left: 0 };
const TABLET_MIN_SHORT_SIDE = 600;
const px = (value: number) => Math.max(0, Math.round(value));

export function createHostDevice(mobileSurface: () => boolean) {
  const safeArea = safeAreaInsets();
  const pointer = platform.idiom === "phone" || platform.idiom === "pad" ? "coarse" : "fine";

  return computed<HostDevice>(() => {
    if (!mobileSurface()) return { formFactor: "desktop", pointer, insets: NO_INSETS, keyboard: 0 };
    const { width, height } = windowSize();
    const isIpad = platform.os === "ios" && platform.idiom === "pad";
    const { top, right, bottom, left } = safeArea();
    return {
      formFactor: isIpad || Math.min(width, height) >= TABLET_MIN_SHORT_SIDE ? "tablet" : "phone",
      pointer,
      insets: { top: px(top), right: px(right), bottom: px(bottom), left: px(left) },
      keyboard: px(keyboardFrame().height),
    };
  }, {
    equals: (old, next) => old !== undefined && old.formFactor === next.formFactor && old.pointer === next.pointer
      && old.keyboard === next.keyboard && old.insets.top === next.insets.top && old.insets.right === next.insets.right
      && old.insets.bottom === next.insets.bottom && old.insets.left === next.insets.left,
  });
}
