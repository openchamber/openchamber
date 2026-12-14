import { z } from "zod";

import {
  buildHtmlRenderDocument,
  htmlRenderTheme,
  insertHeadMarkup,
  readHtmlRenderFrameMessage,
  type HtmlRenderAnswerState,
  type HtmlRenderTheme,
} from "@/components/chat/message/parts/htmlRender";
import type { JsonValue } from "@/lib/opencode/model";
import { runtimeFetch } from "@/lib/runtime-fetch";
import type { Theme } from "@/types/theme";

import { t } from "../lib/i18n";

export type PageAnswer = { sessionId: string; callId: string } &
  ({ summary: string; data: JsonValue } | { declined: true } | { notDrawn: string[] });

const HOST_PREFIX = "openchamber:html-render-host:";
const CHILD_POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'";
const attribute = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const hostScript = (token: string) => `(() => {
  const prefix = ${JSON.stringify(HOST_PREFIX)};
  const token = ${JSON.stringify(token)};
  addEventListener("message", (event) => {
    const page = frames[0];
    if (!page) return;
    if (event.source === page && event.origin === "null") {
      const activated = navigator.userActivation?.isActive ?? true;
      window.nsh?.postMessage(JSON.stringify({ token, activated, message: event.data }));
      return;
    }
    if (event.source !== null && event.source !== window && event.source !== parent) return;
    if (typeof event.data === "string" && event.data.startsWith(prefix)) {
      page.postMessage(JSON.parse(event.data.slice(prefix.length)), "*");
    }
  });
})();`;

export function pageDocument(html: string, title: string, theme: HtmlRenderTheme, options: { token: string; contained: boolean; answerState: HtmlRenderAnswerState; declineLabel: string }): string {
  const isolated = insertHeadMarkup(html, `<meta http-equiv="Content-Security-Policy" content="${CHILD_POLICY}">`);
  const document = buildHtmlRenderDocument(isolated, theme, options);
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<meta http-equiv="Content-Security-Policy" content="frame-src about:; base-uri 'none'; form-action 'none'">`
    + `<style>html,body{margin:0;width:100%;height:100%;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}</style>`
    + `<script>${hostScript(options.token)}</script>`
    + `<iframe sandbox="allow-scripts allow-forms" title="${attribute(title)}" srcdoc="${attribute(document)}"></iframe>`;
}

export const hostMessage = (message: unknown): string => HOST_PREFIX + JSON.stringify(message);

const frameEnvelope = z.object({ token: z.string(), activated: z.boolean(), message: z.unknown() });

export function readPageMessage(raw: string, token: string) {
  try {
    const envelope = frameEnvelope.safeParse(JSON.parse(raw));
    if (!envelope.success || envelope.data.token !== token) return null;
    const { activated, message } = envelope.data;
    // SAFETY: readHtmlRenderFrameMessage parses `data` with zod at run time; NSH declares MessageEvent's data as a string, packages/ui reads the browser's untyped data.
    const parsed = readHtmlRenderFrameMessage({ data: message } as Pick<MessageEvent, "data">);
    return parsed ? { activated, message: parsed } : null;
  } catch {
    return null;
  }
}

export function pageTheme(theme: Theme, rootSize: number, chatFontSize: number, isMobile: boolean): HtmlRenderTheme {
  const rem = 16 * rootSize / 100;
  const scale = isMobile ? 1 : chatFontSize / 100;
  return htmlRenderTheme(theme, {
    rem, text: 0.875 * rem * scale,
    sans: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
    mono: 'ui-monospace, "SFMono-Regular", Menlo, monospace',
  });
}

const errorSchema = z.object({ error: z.string().min(1) }).catch({ error: "" });

export async function answerPage(directory: string | null, answer: PageAnswer): Promise<void> {
  if (!answer.sessionId || !answer.callId) throw new Error(t("chat.htmlRender.answerFailed"));
  const response = await runtimeFetch("/api/openchamber/render/answer", {
    directory,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(answer),
  });
  if (response.ok) return;
  const payload = errorSchema.parse(await response.json().catch(() => null));
  throw new Error(payload.error || t("chat.htmlRender.answerFailed"));
}
