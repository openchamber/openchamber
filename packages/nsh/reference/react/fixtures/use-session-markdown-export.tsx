import * as React from "react";

import { useSessionMarkdownExport } from "@/components/session/sidebar/sessions/useSessionMarkdownExport";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { getRegisteredRuntimeAPIs, registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { RuntimeAPIs } from "@/lib/api/types";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { I18nContext } from "@/lib/i18n/react-context";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import {
  exportDirectory, exportFrameHeight, exportHistory, exportSession, exportTrees, savedExportPath, sessionMarkdownExportState,
} from "../../../src/ui/use-session-markdown-export.states";
import type { ExportState } from "../../../src/ui/use-session-markdown-export.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const popupParts = {
  popup: '[data-slot="dialog-content"]',
  backdrop: '[data-slot="dialog-overlay"]',
  header: '[data-slot="dialog-header"]',
  title: '[data-slot="dialog-title"]',
  description: '[data-slot="dialog-description"]',
  label: '[data-slot="dialog-content"] label',
  checkbox: '[data-slot="dialog-content"] input[type="checkbox"]',
  footer: '[data-slot="dialog-footer"]',
  cancel: '[data-slot="dialog-footer"] button:first-child',
  confirm: '[data-slot="dialog-footer"] button:last-child',
};

function ExportControls({ state }: { state: ExportState }) {
  const { t } = useI18n();
  const { requestExport, dialog } = useSessionMarkdownExport();
  const request = React.useCallback(() => {
    requestExport(exportSession, state.missingDirectory ? null : exportDirectory, exportTrees[state.tree]);
  }, [requestExport, state]);
  React.useEffect(() => {
    if (state.start === "request") request();
  }, [request, state.start]);
  return (
    <>
      <div className="flex items-start p-4">
        <Button data-testid={`${state.id}-trigger`} size="sm" variant="outline" onClick={request}>
          {t("sessions.sidebar.session.menu.exportMarkdown")}
        </Button>
      </div>
      {dialog}
    </>
  );
}

function FixtureRuntime({ state, frame }: { state: ExportState; frame: HTMLDivElement }) {
  const i18n = useI18n();
  const [runtime] = React.useState(() => {
    const childStores = new ChildStoreManager({ seedsSessions: () => false });
    const runtimeKey = getRuntimeKey();
    const messageLoader = new SessionMessageLoader(childStores, {
      runtimeKey,
      sdk: { getSessionMessages: async (id) => ({ items: await exportHistory(state, id), cursor: {} }) },
    });
    return { childStores, messageLoader, runtimeKey, sdk: opencodeClient.getSdkClient(), currentDirectory: { get: () => exportDirectory, subscribe: () => () => {} } };
  });
  React.useLayoutEffect(() => {
    const preventDownload = (event: MouseEvent) => {
      if (event.target instanceof HTMLAnchorElement && event.target.download) event.preventDefault();
    };
    document.addEventListener("click", preventDownload, true);
    const previous = getRegisteredRuntimeAPIs();
    if (state.desktop) {
      // SAFETY: Only this fixture's export hook reads the registered APIs; it uses the VS Code flag, save and reveal.
      registerRuntimeAPIs({
        ...previous,
        runtime: { ...previous?.runtime, isVSCode: true },
        vscode: { saveMarkdown: async () => ({ saved: true, path: savedExportPath }) },
        files: { ...previous?.files, revealPath: async () => ({ success: false }) },
      } as RuntimeAPIs);
    }
    return () => {
      document.removeEventListener("click", preventDownload, true);
      if (state.desktop) registerRuntimeAPIs(previous);
      runtime.messageLoader.dispose();
    };
  }, [runtime, state.desktop]);
  const tag = React.useCallback((root: HTMLElement) => {
    for (const [part, selector] of Object.entries(popupParts)) {
      frame.querySelector(selector)?.setAttribute("data-testid", `${state.id}-${part}`);
    }
    const byKind = new Map<string, number>();
    for (const item of root.querySelectorAll<HTMLElement>("[data-sonner-toast][data-type]")) {
      const kind = item.dataset.type ?? "toast";
      const number = (byKind.get(kind) ?? 0) + 1;
      byKind.set(kind, number);
      const id = `${state.id}-${kind}${number === 1 ? "" : `-${number}`}`;
      item.setAttribute("data-testid", id);
      item.querySelector("[data-title]")?.setAttribute("data-testid", `${id}-title`);
      item.querySelector("[data-button]:not([data-cancel])")?.setAttribute("data-testid", `${id}-action`);
      item.querySelector("[data-close-button]")?.setAttribute("data-testid", `${id}-close`);
    }
  }, [frame, state.id]);
  return (
    <I18nContext.Provider value={state.locale === "ar" ? {
      ...i18n, locale: "ar", direction: "rtl", t: (key, params) => formatMessage(arabic, key, params),
    } : i18n}>
      <OverlayContainerContext.Provider value={frame}>
        <SyncRuntimeContext.Provider value={runtime}>
          <PortalsInFixture />
          <Tagger apply={tag} />
          <Toaster dir={state.locale === "ar" ? "rtl" : "ltr"} />
          <ExportControls state={state} />
        </SyncRuntimeContext.Provider>
      </OverlayContainerContext.Provider>
    </I18nContext.Provider>
  );
}

export function SessionMarkdownExportFixture() {
  const params = new URLSearchParams(location.search);
  const state = sessionMarkdownExportState(location.hash.slice(1) || params.get("unit") || "");
  const [frame, setFrame] = React.useState<HTMLDivElement | null>(null);
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    const previous = window.__OPENCHAMBER_SURFACE__;
    if (state.sheet) window.__OPENCHAMBER_SURFACE__ = "mobile";
    setReady(true);
    return () => { window.__OPENCHAMBER_SURFACE__ = previous; };
  }, [state.sheet]);
  return (
    <div ref={setFrame} dir={state.locale === "ar" ? "rtl" : "ltr"} className="relative isolate overflow-hidden bg-background text-foreground" style={{ width: state.width, height: exportFrameHeight, transform: "translateZ(0)" }}>
      <I18nProvider>{frame && ready ? <FixtureRuntime state={state} frame={frame} /> : null}</I18nProvider>
    </div>
  );
}
