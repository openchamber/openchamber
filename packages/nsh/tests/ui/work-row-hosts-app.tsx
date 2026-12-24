import "../../src/host/install";
import { effect, keymap, mount, signal, Text, View } from "nsh";

import type { SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";
import { applyNodeMarks, parseNodeMarks } from "@/lib/locations/nodes-store";
import { useUIStore } from "@/stores/useUIStore";

import { track } from "../../src/state/bind";
import { MobileSessionList } from "../../src/ui/mobile-session-list";
import { makeListProps, rowModel } from "../../src/ui/mobile-session-list.states";
import { installScreenProviders } from "../app/screen-providers";
import { SessionProjectScroller } from "../../src/ui/session-project-scroller";
import { scrollerFixtureInput, scrollerState } from "../../src/ui/session-project-scroller.states";

const rows: SessionSidebarRow[] = [
  {
    kind: "run", key: "run", estimateSize: 32, depth: 0, laneNodes: [], blockingSessionIds: [], projectId: null, projectLabel: null, groupDirectory: "/work/app",
    renderContext: "project", expansionKey: "run:build", expanded: false, detailed: false,
    run: { key: "build", title: "Build checks", groupSlug: "build", lanes: [], fusions: [], memberIds: [], providerIDs: ["openai"], variants: [], createdAt: 1, lastActivity: 1 },
  },
  { kind: "remote-session", key: "remote", estimateSize: 32, depth: 0, mixed: false, remote: { id: "ses_remote", title: "Release notes", machineName: "Studio", serverId: "server-studio", pin: null } },
  { kind: "remote-session", key: "listed", estimateSize: 32, depth: 0, mixed: false, underMachine: true, remote: { id: "ses_listed", title: "Under its machine", machineName: "Studio", serverId: "server-studio", pin: null } },
];

const machine = (reach: string) => applyNodeMarks(parseNodeMarks([{ id: "0123456789ab", name: "Studio", serverId: "server-studio", state: "complete", reach, projects: [] }]));

function App() {
  const phone = signal(false);
  const closed = signal(0);
  machine("unreachable");
  effect(() => keymap.bind({ f8: () => phone.set(!phone()), f9: () => machine("online") }, { when: "always", forFocus: true, overFocused: true }));
  const input = scrollerFixtureInput(scrollerState("session-project-scroller-base"), 0, () => undefined);
  const list = makeListProps(rows, () => undefined);
  return (
    <View class="h-[400px] w-[320px] bg-sidebar text-foreground">
      <Text>{`open:${track(useUIStore).runOverviewKey}`}</Text>
      <Text>{`closed:${closed()}`}</Text>
      <If when={phone()}>
        <MobileSessionList {...list} model={{ ...list.model, emptyState: null, searchEmptyState: null }} closeSidebar={() => closed.set(closed() + 1)} />
      </If>
      <If when={!phone()}>
        <SessionProjectScroller testID="list" model={{ ...input.model, emptyState: null, searchEmptyState: null, rowModel: rowModel(rows) }} view={{ ...input.view, alwaysShowActions: true }} actions={input.actions} />
      </If>
    </View>
  );
}

installScreenProviders("/work/app");
mount(App);
