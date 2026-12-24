import "../../src/host/install";
import { effect, keymap, mount, signal, Text, View } from "nsh";

import type { SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";

import { installScreenProviders } from "../app/screen-providers";
import { SessionProjectScroller } from "../../src/ui/session-project-scroller";
import { scrollerFixtureInput, scrollerState } from "../../src/ui/session-project-scroller.states";

const rowsAt = (change: number): SessionSidebarRow[] => [
  {
    kind: "run", key: "run", estimateSize: 32, depth: 0, laneNodes: [], blockingSessionIds: [], projectId: null, projectLabel: null, groupDirectory: "/work/app",
    renderContext: "project", expansionKey: "run:build", expanded: false, detailed: false,
    run: { key: "build", title: "Build checks", groupSlug: "build", lanes: [], fusions: [], memberIds: [], providerIDs: ["openai"], variants: [], createdAt: 1, lastActivity: change },
  },
];

function App() {
  const change = signal(0);
  effect(() => keymap.bind({ f9: () => change.set(change() + 1) }, { when: "always", forFocus: true, overFocused: true }));
  const input = scrollerFixtureInput(scrollerState("session-project-scroller-base"), 0, () => undefined);
  const model = () => {
    const rows = rowsAt(change());
    return { ...input.model, emptyState: null, searchEmptyState: null, rowModel: { ...input.model.rowModel, rows, rowIndexByKey: new Map(rows.map((row, index) => [row.key, index])) } };
  };
  return (
    <View class="h-[400px] w-[280px] bg-sidebar text-foreground">
      <Text>{`changes:${change()}`}</Text>
      <SessionProjectScroller testID="list" model={model()} view={{ ...input.view, alwaysShowActions: true }} actions={input.actions} />
    </View>
  );
}

installScreenProviders("/work/app");
mount(App);
