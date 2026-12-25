import { buildReceivedPageShell, lockDownReceivedDocument, SHARE_HOST_SOURCE } from "@/components/chat/sharePages/received/receivedPageDocument";
import type { JsonValue } from "@/lib/opencode/model";

import type { ReceivedPageShell } from "../../ui/received-page-frame";

const hostWindow = (token: string) => `(() => {
  const app = window.parent;
  const bridge = window.nsh;
  const relay = Object.freeze({ postMessage: (message) => bridge.postMessage(JSON.stringify({ ...message, token: ${JSON.stringify(token)} })) });
  const fromApp = (event) => app === window ? event.source === null && !event.isTrusted : event.source === app;
  const headOf = (html) => Object.getOwnPropertyDescriptor(Document.prototype, "head").get.call(new DOMParser().parseFromString(html, "text/html"));
  const lockDown = (page, locked) => {
    const head = headOf(page);
    head.prepend(...headOf(locked).childNodes);
    return "<!doctype html>" + head.parentNode.outerHTML;
  };
  const read = (text) => {
    const message = JSON.parse(text);
    if (message.type === "page") message.page = lockDown(message.page, message.locked);
    return message;
  };
  return {
    parent: relay,
    addEventListener: (type, listener) => window.addEventListener(type, (event) => {
      if (fromApp(event)) listener({ source: relay, data: read(event.data) });
      else listener(event);
    }),
  };
})()`;

export function receivedPageShellHtml(colorScheme: "light" | "dark", refusal: string, token: string): string {
  const url = buildReceivedPageShell(colorScheme, refusal);
  return decodeURIComponent(url.slice(url.indexOf(",") + 1))
    .replace("<head>", () => '<head><base href="https://received-page.invalid/">')
    .replace(/<script>([\s\S]*)<\/script>/, (_, script: string) => `<script>(function(window){${script}})(${hostWindow(token)});</script>`);
}

export const receivedPageShell = (shellHtml: string, token: string, page: string, answer: JsonValue | null): ReceivedPageShell => ({
  html: shellHtml,
  token,
  page,
  locked: lockDownReceivedDocument("", answer),
  hostSource: SHARE_HOST_SOURCE,
});
