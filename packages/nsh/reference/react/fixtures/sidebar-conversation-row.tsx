import { useLayoutEffect, useRef, useState } from "react";

import {
  SidebarConversationRow,
  SidebarSearchArchivedCaption,
  SidebarSearchMore,
  SidebarSearchShowMore,
} from "@/components/session/sidebar/SidebarConversationRow";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import {
  SIDEBAR_CURRENT_SESSION, sidebarConversationRowStates, sidebarFirstHit, sidebarMatchCursor, sidebarMatchResult, sidebarOtherRoleHit, sidebarSecondHit,
} from "../../../src/ui/sidebar-conversation-row.states";
import { Tag, Tagger } from "./tag";

const noop = () => {};

function tag(root: HTMLElement) {
  for (const state of sidebarConversationRowStates) {
    if (state.kind !== "row") continue;
    const row = root.querySelector(`[data-testid="${state.id}"]`);
    const set = (node: Element | null | undefined, part: string) => node?.setAttribute("data-testid", `${state.id}-${part}`);
    for (const part of ["result", "title", "title-action", "age", "excerpt-action", "more-matches"]) {
      set(row?.querySelector(`[data-conversation-${part}]`), part === "result" ? part : `result-${part}`);
    }
    const matches = row?.querySelector("[data-sidebar-other-matches]");
    set(matches, "matches");
    set(matches?.querySelector("[role='status']"), "matches-status");
    set(matches?.querySelector("[data-sidebar-matches-more]"), "matches-more");
    matches?.querySelectorAll("[data-sidebar-message-match]").forEach((hit) => {
      set(hit, `matches-hit-${hit.getAttribute("data-sidebar-message-match")}`);
    });
  }
}

export function SidebarConversationRowFixture() {
  const [ready, setReady] = useState(false);
  const [author, setAuthor] = useState<"user" | "any" | "assistant">("user");
  const [searchIn, setSearchIn] = useState<"everything" | "titles">("everything");
  const pageMode = useRef<"fail" | "pending" | "normal">("normal");
  const resumePage = useRef<(() => void) | null>(null);
  const otherRuntime = useRef(false);
  const initialRuntime = useRef(getRuntimeKey());
  useLayoutEffect(() => {
    const previous = useUIStore.getState();
    const selected = useSessionUIStore.getState().currentSessionId;
    const fetch = window.fetch;
    const config = Object.getOwnPropertyDescriptor(window, "__VSCODE_CONFIG__");
    const runtime = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
    if (new URLSearchParams(location.search).get("surface") === "vscode") {
      Object.defineProperty(window, "__VSCODE_CONFIG__", { configurable: true, value: { panelType: "chat" } });
    }
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.pathname !== "/api/openchamber/message-search") return fetch.call(window, input, init);
      const sessionId = url.searchParams.get("session");
      const state = sidebarConversationRowStates.find((entry) => entry.kind === "row" && entry.result.sessionId === sessionId);
      if (state?.kind !== "row") return new Response(null, { status: 404 });
      if (state.searchResponse === "unavailable") return new Response(null, { status: 503 });
      if (state.searchResponse === "error") return new Response(null, { status: 500 });
      if (state.searchResponse === "pending") return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      });
      const after = url.searchParams.has("before");
      if (after && pageMode.current === "fail") {
        pageMode.current = "normal";
        return new Response(null, { status: 500 });
      }
      const rows = after ? [sidebarSecondHit] : [sidebarFirstHit, sidebarOtherRoleHit, { ...sidebarFirstHit, id: sidebarMatchResult.messageId }];
      const response = () => Response.json({
        status: "ok", next: after ? null : sidebarMatchCursor, index: null,
        hits: rows.map((hit) => ({
          ...hit, sessionId: state.result.sessionId, sessionTitle: state.result.title,
          directory: state.result.directory, createdAt: 1, archived: state.result.archived,
        })),
      });
      if (after && pageMode.current === "pending") {
        pageMode.current = "normal";
        return new Promise((resolve) => { resumePage.current = () => resolve(response()); });
      }
      return response();
    };
    useUIStore.setState({ messageSearchEnabled: true, runOverviewKey: null });
    useSessionUIStore.setState({ currentSessionId: SIDEBAR_CURRENT_SESSION });
    setReady(true);
    return () => {
      window.fetch = fetch;
      if (config) Object.defineProperty(window, "__VSCODE_CONFIG__", config);
      else Reflect.deleteProperty(window, "__VSCODE_CONFIG__");
      if (otherRuntime.current) switchRuntimeEndpoint(runtime);
      useUIStore.setState({ messageSearchEnabled: previous.messageSearchEnabled, runOverviewKey: previous.runOverviewKey });
      useSessionUIStore.setState({ currentSessionId: selected });
    };
  }, []);
  if (!ready) return null;
  const controls = [
    { id: "author", choose: () => setAuthor((current) => current === "any" ? "user" : "any") },
    { id: "assistant", choose: () => setAuthor("assistant") },
    { id: "scope", choose: () => setSearchIn((current) => current === "titles" ? "everything" : "titles") },
    { id: "enabled", choose: () => useUIStore.setState((state) => ({ messageSearchEnabled: !state.messageSearchEnabled })) },
    { id: "cover", choose: () => useUIStore.setState((state) => ({ runOverviewKey: state.runOverviewKey ? null : "fixture" })) },
    { id: "fail-page", choose: () => { pageMode.current = "fail"; } },
    { id: "hold-page", choose: () => { pageMode.current = "pending"; } },
    { id: "resume-page", choose: () => { resumePage.current?.(); resumePage.current = null; } },
    { id: "runtime", choose: () => {
      otherRuntime.current = !otherRuntime.current;
      switchRuntimeEndpoint({ apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: otherRuntime.current ? "fixture-runtime-b" : initialRuntime.current });
    } },
  ];
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {sidebarConversationRowStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <Tag id={state.id}>
                {state.kind === "row" ? (
                  <SidebarConversationRow
                    result={state.result}
                    context={state.context}
                    mobile={state.mobile}
                    search={state.query ? { query: state.query, author, searchIn, loadMore: noop, showMore: noop } : undefined}
                  />
                ) : state.kind === "more" ? (
                  <SidebarSearchMore mobile={state.mobile} onLoadMore={noop} />
                ) : state.kind === "archived" ? (
                  <SidebarSearchArchivedCaption />
                ) : (
                  <SidebarSearchShowMore section="archived" hidden={state.hidden} mobile={state.mobile} onShow={noop} />
                )}
              </Tag>
            </div>
          ))}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {controls.map(({ id, choose }) => <button key={id} type="button" data-testid={`sidebar-conversation-row-control-${id}`} onClick={choose}>{id}</button>)}
          </div>
          <Tagger apply={tag} />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
