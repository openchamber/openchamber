import { useLayoutEffect, useState } from "react";

import { ElectronMiniChatApp } from "@/apps/ElectronMiniChatApp";
import { useI18n, useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { getSyncChildStores } from "@/sync/sync-refs";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { createWebAPIs } from "../../../../web/src/api/index";
import { miniConfigs, miniDirectory, miniId, miniModes, miniSession } from "../../../src/ui/electron-mini-chat-app.states";
import type { MiniMode } from "../../../src/ui/electron-mini-chat-app.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

const apis = createWebAPIs();
const setActivity = (busy: boolean) => {
  getSyncChildStores().getChild(miniDirectory)?.setState({
    session: [miniSession], session_status: { [miniId]: { type: busy ? "busy" : "idle" } }, sessionStatusReady: true,
  });
};

function HostedApp({ mode }: { mode: MiniMode }) {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const original = location.href;
    const url = new URL(original);
    const config = miniConfigs[mode];
    for (const [key, value] of Object.entries(config)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    history.replaceState(history.state, "", url);
    useSessionUIStore.setState({
      currentSessionId: mode === "session" ? miniId : null,
      currentSessionDirectory: config.directory,
      newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, open: false },
    });
    setReady(true);
    return () => history.replaceState(history.state, "", original);
  }, [mode]);
  useLayoutEffect(() => {
    if (!ready || mode !== "session") return;
    let frame: number;
    const seed = () => {
      if (getSyncChildStores().getChild(miniDirectory)) setActivity(true);
      else frame = requestAnimationFrame(seed);
    };
    frame = requestAnimationFrame(seed);
    return () => cancelAnimationFrame(frame);
  }, [mode, ready]);
  return ready ? <Tag id="electron-mini-chat-app"><ElectronMiniChatApp apis={apis} /></Tag> : null;
}

function Samples() {
  const { label, t } = useI18n();
  const [mode, setMode] = useState<MiniMode>("session");
  const [narrow, setNarrow] = useState(false);
  const [busy, setBusy] = useState(true);
  return (
    <>
      <PortalsInFixture />
      <Tagger apply={(root) => {
        const app = root.querySelector('[data-testid="electron-mini-chat-app"]');
        app?.querySelector('[data-chat-input="true"] .cm-content')?.setAttribute("data-testid", "mini-composer");
        [...app?.querySelectorAll("main div") ?? []].find((node) => node.textContent === t("miniChat.unavailable.title"))
          ?.setAttribute("data-testid", "mini-unavailable");
      }} />
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
        <div className="flex max-w-[610px] flex-wrap gap-2">
          {miniModes.map((next) => <button key={next} type="button" data-testid={`mini-${next}`} onClick={() => setMode(next)}>{next}</button>)}
          <button type="button" data-testid="mini-busy" onClick={() => { setActivity(!busy); setBusy(!busy); }}>Toggle running state</button>
          <button type="button" data-testid="mini-rtl" onClick={() => { setNarrow(true); void useI18nStore.getState().setLocale("he"); }}>{label("he")}</button>
        </div>
        <div dir={narrow ? "rtl" : "ltr"} style={{ width: narrow ? 310 : 610, height: 560 }}>
          <HostedApp key={mode} mode={mode} />
        </div>
      </div>
    </>
  );
}

export function ElectronMiniChatAppFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const originalFetch = window.fetch;
    const directory = useDirectoryStore.getState();
    const projects = useProjectsStore.getState();
    const sessions = useSessionUIStore.getState();
    useDirectoryStore.setState({ currentDirectory: miniDirectory });
    useProjectsStore.setState({ projects: [{ id: "mini-project", path: miniDirectory }], activeProjectId: "mini-project" });
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input.toString(), location.href);
      const path = url.pathname;
      if (path.endsWith("/event")) return new Response(new ReadableStream(), { headers: { "content-type": "text/event-stream" } });
      if (path.endsWith(`/session/${miniId}/interrupt`)) {
        setActivity(false);
        return Response.json(true);
      }
      if (path.endsWith(`/session/${miniId}`)) return Response.json(miniSession);
      if (path.endsWith("/session") || path.endsWith("/message")) return Response.json([]);
      if (path.includes("/session/ses_missing_mini_chat")) return Response.json({}, { status: 404 });
      return originalFetch(input, init);
    };
    opencodeClient.reconnectToRuntimeBaseUrl();
    setReady(true);
    return () => {
      window.fetch = originalFetch;
      useDirectoryStore.setState(directory);
      useProjectsStore.setState(projects);
      useSessionUIStore.setState(sessions);
      opencodeClient.reconnectToRuntimeBaseUrl();
    };
  }, []);
  return ready ? <LogoProviders><Samples /></LogoProviders> : null;
}
