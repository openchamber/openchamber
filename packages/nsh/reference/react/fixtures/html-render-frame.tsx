import * as React from "react";

import { ParityProviders } from "@/components/chat/engine/native/testing/ParityProviders";
import { ShownPage } from "@/components/chat/message/parts/HtmlRenderFrame";
import { useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { RuntimeAPIs } from "@/lib/api/types";
import { useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { useUIStore } from "@/stores/useUIStore";
import { applyGlobalBlockingRequestEvents } from "@/sync/global-blocking-requests";
import { applyLaterPages } from "@/sync/later-pages";

import { FRAME_UNIT, frameState, makePart } from "../../../src/ui/html-render-frame.states";
import { Tagger } from "./tag";

const state = frameState(new URLSearchParams(location.search).get("unit"));
const part = makePart(state);
const directory = "/workspace";

function FixturePage() {
  const { t } = useI18n();
  const tagParts = React.useCallback((root: HTMLElement) => {
    const page = root.querySelector("[data-html-render]")?.parentElement;
    const tag = (node: Element | null | undefined, suffix: string) => node?.setAttribute("data-testid", suffix ? `${FRAME_UNIT}-${suffix}` : FRAME_UNIT);
    tag(page, "");
    if (!page) return;
    tag(page.querySelector("[data-html-render]"), "frame");
    tag(page.querySelector("iframe"), "document");
    tag(page.querySelector("[data-html-render-loading]"), "loading");
    tag(page.querySelector("[data-html-render-not-drawn]"), "not-drawn");
    tag(page.querySelector("[data-html-render-status]"), "status");
    tag(page.querySelector("[data-html-render-note]"), "note");
    tag(page.querySelector("[data-html-render-note] textarea"), "note-input-field");
    const labels = new Map([
      [t("chat.htmlRender.fullscreen"), "fullscreen"],
      [t("chat.htmlRender.download"), "download"],
      [t("contextPanel.browser.annotate.toggle"), "annotate"],
      [t("chat.htmlRender.decline"), "decline"],
      [t("chat.uiBlock.note.add"), "note-toggle"],
      [t("chat.uiBlock.note.answerOnly"), "note-send"],
    ]);
    for (const button of page.querySelectorAll("button")) {
      const id = labels.get(button.getAttribute("aria-label") ?? button.textContent?.trim() ?? "");
      if (id) tag(button, id);
    }
  }, [t]);
  React.useLayoutEffect(() => {
    const observer = new MutationObserver(() => {
      const dialog = document.querySelector('[data-slot="dialog-content"]');
      dialog?.setAttribute("data-testid", `${FRAME_UNIT}-dialog`);
      dialog?.querySelector("iframe")?.setAttribute("data-testid", `${FRAME_UNIT}-fullscreen-document`);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return (
    <TooltipProvider>
      <Tagger apply={tagParts} />
      <div className="bg-background p-2" dir={state.locale === "ar" ? "rtl" : "ltr"} style={{ width: state.width ?? 600 }}><ShownPage part={part} /></div>
      <Toaster />
    </TooltipProvider>
  );
}

export function HtmlRenderFrameFixture() {
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    const priorMobile = useUIStore.getState().isMobile;
    const priorOffline = useConnectionRecoveryStore.getState().actionsUnavailable;
    useUIStore.setState({ isMobile: state.mobile === true });
    useConnectionRecoveryStore.setState({ actionsUnavailable: state.offline === true });
    const runtime = { isVSCode: state.vscode === true };
    // SAFETY: the registered runtime supplies only the VS Code feature flag; ParityProviders provides the complete context used by React.
    const apis = { runtime } as RuntimeAPIs;
    registerRuntimeAPIs(apis);
    if (state.mode === "waiting") applyGlobalBlockingRequestEvents(directory, [{ type: "openchamber.page-waiting", properties: { sessionID: part.sessionID, directory, page: { id: part.callID, title: "Release preview" } } }]);
    if (state.mode === "later") applyLaterPages(1, part.sessionID, [{ sessionID: part.sessionID, callID: part.callID, status: "open" }]);
    const fetch = window.fetch;
    window.fetch = (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (path.endsWith("/markdown-image-grants") && state.pendingImages) return new Promise<Response>(() => undefined);
      if (path === "/api/openchamber/render/answer") return Promise.resolve(Response.json(state.rejectAnswer ? { error: "Fixture rejected the answer" } : {}, { status: state.rejectAnswer ? 422 : 200 }));
      return fetch.call(window, input, init);
    };
    if (state.locale) void useI18nStore.getState().setLocale(state.locale).then(() => setReady(true));
    else setReady(true);
    return () => {
      window.fetch = fetch;
      registerRuntimeAPIs(null);
      useUIStore.setState({ isMobile: priorMobile });
      useConnectionRecoveryStore.setState({ actionsUnavailable: priorOffline });
    };
  }, []);
  return ready ? <ParityProviders sessionId={part.sessionID} directory={directory}><FixturePage /></ParityProviders> : null;
}
