import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";
import { z } from "zod";

import { WorkStatusSectionList } from "@/components/chat/work-status/WorkStatusSectionList";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import { useI18nStore } from "@/lib/i18n";
import { useGitStore } from "@/stores/useGitStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api";

import { statusView, workStatusSectionListStates, type WorkStatusSectionListState } from "../../../src/ui/work-status-section-list.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const sdk = OpenCode.make({
  baseUrl: "https://work-status-fixture.test",
  fetch: async (request) => {
    const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
    if (path.endsWith("/event")) return new Response(new ReadableStream(), { headers: { "content-type": "text/event-stream" } });
    if (path.endsWith("/location")) return Response.json({ directory: "/repo", project: { id: "repo", directory: "/repo", canonical: "/repo" } });
    if (path.endsWith("/shell")) return Response.json({ location: { directory: null }, data: [] });
    return Response.json(path.endsWith("/session/active") ? {} : { data: [] });
  },
});
const requestSchema = z.object({ method: z.string(), query: z.object({ sessionId: z.string().optional() }).optional() });

function Frame({ state, lifecycle, finish, load }: { state: WorkStatusSectionListState; lifecycle: boolean; finish: () => void; load: () => void }) {
  const [visible, setVisible] = useState(state.visible);
  const [session, setSession] = useState(state.sessionId);
  return (
    <div dir={state.direction} data-testid={state.id} style={{ width: state.width }}>
      {lifecycle ? (
        <div style={{ display: "flex", gap: 8 }}>
          <button data-testid={`${state.id}-hide`} onClick={() => setVisible(false)}>Hide</button>
          <button data-testid={`${state.id}-switch`} onClick={() => { setSession("ses_b"); setVisible(true); }}>Switch</button>
          <button data-testid={`${state.id}-finish`} onClick={finish}>Finish</button>
          <button data-testid={`${state.id}-load`} onClick={load}>Load</button>
        </div>
      ) : null}
      <WorkStatusSectionList
        sessionId={session}
        directory={state.directory}
        repositoryEnabled={state.repositoryEnabled}
        layout={state.layout}
        visible={visible}
      />
    </div>
  );
}

export function WorkStatusSectionListFixture() {
  const [apis] = useState(() => createWebAPIs());
  const params = new URLSearchParams(location.search);
  const lifecycle = params.get("scenario") === "source-lifecycle";
  const translated = params.get("locale") === "ar";
  const [scenario] = useState(() => ({ finish: () => {}, load: () => {} }));
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previousExpanded = useUIStore.getState().workStatusExpandedSections;
    const previousGit = useGitStore.getState().directories;
    useUIStore.setState({ workStatusExpandedSections: {} });
    const directories = new Map(previousGit);
    const now = Date.now();
    for (const state of workStatusSectionListStates) {
      if (!state.gitStatus || !state.directory) continue;
      directories.set(state.directory, {
        isGitRepo: true, repoUnreadable: null, status: state.gitStatus,
        linesOwed: false, branches: null, log: null, identity: null,
        diffCache: new Map(), indexRevision: 0,
        lastRepoCheckAt: now, lastStatusFetch: now, lastStatusChange: now,
        lastLogFetch: 0, lastBranchesFetch: 0, lastIdentityFetch: 0, logMaxCount: 0,
        askedRemoteOnlyBranches: [], isLoadingStatus: false, isLoadingLog: false,
        isLoadingBranches: false, isLoadingIdentity: false,
      });
    }
    useGitStore.setState({ directories });
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.origin).pathname;
      const guest = /^\/api\/guests\/([^/]+)\/service\/request$/.exec(path)?.[1];
      if (!guest) {
        if (path === "/api/session-warming") return Response.json({ revision: 1, enabled: false, minutes: 60, sessions: [] });
        return path.startsWith("/api/") ? Response.json({}) : original(input, init);
      }
      const raw = init?.body ?? (input instanceof Request ? await input.text() : "{}");
      const request = requestSchema.parse(JSON.parse(String(raw)));
      const session = request.query?.sessionId || "draft";
      if (request.method === "POST") {
        if (!lifecycle) return Response.json({ status: 204, body: "" });
        return new Promise((resolve) => { scenario.finish = () => resolve(Response.json({ status: 204, body: "" })); });
      }
      const respond = () => Response.json({ status: 200, body: JSON.stringify(statusView(guest, session)) });
      if (session === "ses_b") return new Promise((resolve) => { scenario.load = () => resolve(respond()); });
      return respond();
    };
    if (translated) void useI18nStore.getState().setLocale("ar").then(() => setReady(true));
    else setReady(true);
    return () => {
      globalThis.fetch = original;
      useUIStore.setState({ workStatusExpandedSections: previousExpanded });
      useGitStore.setState({ directories: previousGit });
    };
  }, [lifecycle, scenario, translated]);
  const states = lifecycle ? workStatusSectionListStates.filter((state) => state.id === "work-status-section-list-monitor") : workStatusSectionListStates;
  const tag = (root: HTMLElement) => {
    for (const { id } of states) {
      const frame = root.querySelector(`[data-testid="${id}"]`);
      for (const section of frame?.querySelectorAll("section[data-work-status-section]") ?? []) {
        const name = section.getAttribute("data-work-status-section");
        section.setAttribute("data-testid", `${id}-${name}`);
      }
    }
  };
  return (
    <LogoProviders>
      <TooltipProvider>
        <RuntimeAPIProvider apis={apis}>
          <SyncProvider sdk={sdk} directory="/repo">
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {ready && states.map((state) => (
                <Frame key={state.id} state={state} lifecycle={lifecycle} finish={() => scenario.finish()} load={() => scenario.load()} />
              ))}
            </div>
            <Tagger apply={tag} />
          </SyncProvider>
        </RuntimeAPIProvider>
      </TooltipProvider>
    </LogoProviders>
  );
}
