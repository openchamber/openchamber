import { platform, untracked, View, WebView } from "nsh";
import type { ViewRef } from "nsh";

import { ownHostOnly } from "../ui/webview-hosts";
import { pageSeam } from "../web/page/seam";
import { elementOf } from "../web/page/view-ref";

export type PdfFrameProps = { src: string; name: string; testID?: string };

const attribute = (text: string) => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

export function pdfPage(src: string, name: string): string | undefined {
  if (!src.startsWith("data:application/pdf;base64,")) return undefined;
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; frame-src data:">`
    + `<style>html,body{margin:0;height:100%;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}</style>`
    + `<iframe title="${attribute(name)}" src="${attribute(src)}"></iframe>`;
}

export function PdfFrame(props: PdfFrameProps) {
  const seam = platform.os === "web" ? pageSeam() : undefined;
  if (!seam) {
    return () => {
      const html = pdfPage(props.src, props.name);
      return (
        <WebView testID={props.testID} src={html === undefined ? props.src : undefined} html={html} allowNavigation={ownHostOnly(props.src)}
          accessibilityLabel={props.name} class="h-full w-full" />
      );
    };
  }
  const page = seam.root.ownerDocument;
  const hold = (view: ViewRef) => {
    const frame = page.createElement("iframe");
    frame.setAttribute("title", untracked(() => props.name));
    frame.setAttribute("style", "position:absolute;inset:0;width:100%;height:100%;border:none");
    frame.src = untracked(() => props.src);
    const box = elementOf(view);
    if (box) box.appendChild(frame);
    else seam.hold(view, frame);
  };
  return <View testID={props.testID} class="relative h-full w-full" ref={hold} />;
}
