import { host, signal, Text, View } from "nsh";

import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import {
  SidebarConversationRow,
  SidebarSearchArchivedCaption,
  SidebarSearchMore,
  SidebarSearchShowMore,
} from "../../src/ui/sidebar-conversation-row";
import type { SidebarMessageMatchesState } from "../../src/ui/sidebar-conversation-row";
import {
  SIDEBAR_CURRENT_SESSION, sidebarConversationRowStates, sidebarFirstHit, sidebarMatchCursor, sidebarMatchResult, sidebarOtherRoleHit, sidebarSecondHit,
} from "../../src/ui/sidebar-conversation-row.states";
import { probe } from "../probe";

const hit = ({ id, role, snippet }: typeof sidebarFirstHit | typeof sidebarSecondHit | typeof sidebarOtherRoleHit) => {
  const [before, match, after] = snippet.split(/[\uE000\uE001]/);
  return { id, role, segments: [{ text: before, matched: false }, { text: match, matched: true }, { text: after, matched: false }] };
};

export function SidebarConversationRowFixture() {
  useUIStore.setState({ messageSearchEnabled: true, runOverviewKey: null });
  useSessionUIStore.setState({ currentSessionId: SIDEBAR_CURRENT_SESSION });
  const author = signal<"user" | "any" | "assistant">("user");
  const searchIn = signal<"everything" | "titles">("everything");
  const page = signal<"first" | "pending" | "failed" | "second">("first");
  const pageMode = signal<"fail" | "pending" | "normal">("normal");
  const runtime = signal(false);
  const initialRuntime = getRuntimeKey();
  const controls = [
    { id: "author", choose: () => author.set(author() === "any" ? "user" : "any") },
    { id: "assistant", choose: () => author.set("assistant") },
    { id: "scope", choose: () => searchIn.set(searchIn() === "titles" ? "everything" : "titles") },
    { id: "enabled", choose: () => useUIStore.setState((state) => ({ messageSearchEnabled: !state.messageSearchEnabled })) },
    { id: "cover", choose: () => useUIStore.setState((state) => ({ runOverviewKey: state.runOverviewKey ? null : "fixture" })) },
    { id: "fail-page", choose: () => pageMode.set("fail") },
    { id: "hold-page", choose: () => pageMode.set("pending") },
    { id: "resume-page", choose: () => { pageMode.set("normal"); if (page() === "pending") page.set("second"); } },
    { id: "runtime", choose: () => {
      runtime.set(!runtime());
      switchRuntimeEndpoint({ apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: runtime() ? "fixture-runtime-b" : initialRuntime });
    } },
  ];
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sidebarConversationRowStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          {state.kind === "row" ? (
            <SidebarConversationRow
              testID={state.id}
              result={state.result}
              context={state.context}
              mobile={state.mobile}
              search={state.query ? { query: state.query, author: author(), searchIn: searchIn(), loadMore: probe(`loadMore:${state.id}`), showMore: probe(`showMore:${state.id}`) } : undefined}
              isVSCodeRuntime={host.params.surface === "vscode"}
              formatAge={(updatedAt) => `${Math.floor((Date.now() - updatedAt) / 60_000)}m`}
              excerptSegments={state.excerptSegments}
              openSession={(sessionId, messageId) => probe(`open:${sessionId}:${messageId ?? "none"}`)()}
              onOpened={probe(`opened:${state.id}`)}
              messageMatches={(request) => {
                probe(`matches:${request.sessionId}:${request.query}:${request.role ?? "any"}:${request.lifecycle}:${request.limit}`)();
                const search = (): SidebarMessageMatchesState => {
                  if (state.searchResponse === "pending") return { status: "loading", hits: [] };
                  if (state.searchResponse === "error") return { status: "error", hits: [] };
                  if (state.searchResponse) return { status: state.searchResponse };
                  const hits = [hit(sidebarFirstHit), hit(sidebarOtherRoleHit), { ...hit(sidebarFirstHit), id: sidebarMatchResult.messageId }];
                  const current = page();
                  return {
                    status: "ready", hits: current === "second" ? [...hits, hit(sidebarSecondHit)] : hits,
                    next: current === "second" ? null : sidebarMatchCursor,
                    loadingMore: current === "pending", pageError: current === "failed",
                  };
                };
                return {
                  get state() { return search(); },
                  loadMore: () => {
                    probe(`page:${state.id}:${sidebarMatchCursor}`)();
                    const mode = pageMode();
                    pageMode.set("normal");
                    page.set(mode === "fail" ? "failed" : mode === "pending" ? "pending" : "second");
                  },
                };
              }}
            />
          ) : state.kind === "more" ? (
            <SidebarSearchMore testID={state.id} mobile={state.mobile} onLoadMore={probe(`more:${state.id}`)} />
          ) : state.kind === "archived" ? (
            <SidebarSearchArchivedCaption testID={state.id} />
          ) : (
            <SidebarSearchShowMore testID={state.id} section="archived" hidden={state.hidden} mobile={state.mobile} onShow={(section) => probe(`show:${state.id}:${section}`)()} />
          )}
        </View>
      ))}
      <View class="flex-row flex-wrap gap-2">
        {controls.map(({ id, choose }) => (
          <View testID={`sidebar-conversation-row-control-${id}`} role="button" onPress={choose}><Text>{id}</Text></View>
        ))}
      </View>
    </View>
  );
}
