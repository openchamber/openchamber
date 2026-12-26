import { platform, untracked, View } from "nsh";
import type { ViewRef } from "nsh";

import { isExternalHttpUrl } from "@/lib/externalUrlSafety";

import type { BrowserFrameContentProps } from "../ui/browser-frame";
import { pageSeam } from "../web/page/seam";
import { elementOf } from "../web/page/view-ref";

const FRAME_SANDBOX = "allow-scripts allow-forms allow-same-origin allow-popups";
const OWN_PAGE_SANDBOX = "allow-scripts allow-forms allow-popups";

export function frameSandbox(src: string, appOrigin: string): string | null {
  if (!isExternalHttpUrl(src)) return null;
  return new URL(src).origin === appOrigin ? OWN_PAGE_SANDBOX : FRAME_SANDBOX;
}

export function PageFrame(props: BrowserFrameContentProps) {
  const seam = platform.os === "web" ? pageSeam() : undefined;
  if (!seam) return null;
  const page = seam.root.ownerDocument;
  const src = untracked(() => props.src);
  const sandbox = frameSandbox(src, page.defaultView.location.origin);
  if (sandbox === null) return null;
  const hold = (view: ViewRef) => {
    const frame = page.createElement("iframe");
    frame.setAttribute("sandbox", sandbox);
    frame.setAttribute("referrerpolicy", "same-origin");
    frame.setAttribute("title", untracked(() => props.title));
    frame.setAttribute("style", "position:absolute;inset:0;width:100%;height:100%;border:none;background:#fff");
    frame.addEventListener("load", () => props.onLoad());
    frame.src = src;
    const box = elementOf(view);
    if (box) box.appendChild(frame);
    else seam.hold(view, frame);
  };
  return <View class="absolute inset-0" ref={hold} />;
}
