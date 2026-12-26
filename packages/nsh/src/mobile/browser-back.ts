import { effect, platform, untracked } from "nsh";

import { pageSeam } from "../web/page/seam";

export const browserBackPressed = (): boolean =>
  platform.os === "web" && pageSeam()?.root.ownerDocument.defaultView.event?.type === "popstate";

export function followBrowserBack(open: () => boolean, back: () => void) {
  if (platform.os !== "web") return;
  effect(() => (open() ? pageSeam()?.back(() => untracked(back)) : undefined));
}
