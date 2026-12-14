import { effect, lifecycle, platform, untracked } from "nsh";
import { BackHandler, isAvailable as mobileAvailable } from "nsh/mobile";

const phone = platform.os === "ios" || platform.os === "android";

/**
 * Runs `onResume` when the phone app returns after it left the foreground, as React's
 * useNativeMobileLifecycle does for the Capacitor app: once per return, never at start.
 */
export function onResumeAfterInactive(onResume: () => void) {
  if (!phone) return;
  let wasInactive = false;
  effect(() => {
    const state = lifecycle();
    if (state !== "active") {
      wasInactive = true;
      return;
    }
    if (!wasInactive) return;
    wasInactive = false;
    untracked(onResume);
  });
}

/**
 * The hardware back button: the open layers' handler first, then a subagent session goes
 * back to its parent unless the run overview is open, else the system's default (the app
 * goes to the background), as React's useAndroidParentSessionBack.
 */
export function bindParentSessionBack(options: {
  onBack: () => boolean;
  overviewOpen: () => boolean;
  returnToParent: () => (() => void) | null;
}) {
  if (!mobileAvailable) return;
  effect(() => BackHandler.on("press", () => {
    if (options.onBack()) return true;
    const parent = untracked(options.returnToParent);
    if (untracked(options.overviewOpen) || !parent) return false;
    parent();
    return true;
  }));
}
