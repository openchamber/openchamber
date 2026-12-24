import { signal, Text, View } from "nsh";

import { Button } from "../../src/ui/button";
import { MobileSessionsSheet } from "../../src/ui/mobile-sessions-sheet";
import type { MobileSessionsSheetProps } from "../../src/ui/mobile-sessions-sheet";
import { mobileSessionsStates, sheetProjects, sheetVariant, showSheetFooter } from "../../src/ui/mobile-sessions-sheet.states";
import type { MobileSessionsState } from "../../src/ui/mobile-sessions-sheet.states";
import { probe } from "../probe";

export function MobileSessionsSheetFixture() {
  const state = signal<MobileSessionsState>("sidebar");
  const open = signal(true);
  const projects = signal(sheetProjects("sidebar"));
  const settings = signal<NonNullable<MobileSessionsSheetProps["settings"]>>({
    sort: "manual", grouping: "project", showPinned: true, showWork: true, keepPinned: false, keepWork: false,
  });
  const note = (value: string) => probe(value)();
  const select = (next: MobileSessionsState) => {
    state.set(next);
    projects.set(sheetProjects(next));
    settings.set({ ...settings(), sort: "manual", grouping: next === "time" ? "time" : "project" });
    open.set(next !== "closed");
  };
  const sheet = (variant: "drawer" | "sidebar") => (
    <MobileSessionsSheet open={open()} onOpenChange={(value) => { note(`open:${value}`); open.set(value); }} variant={variant}
      direction={state() === "rtl" ? "rtl" : "ltr"} projects={projects()} settings={settings()} sessionWorkEnabled canMarkAllRead={state() === "footer"}
      setSettings={(patch) => { settings.set({ ...settings(), ...patch }); note(`settings:${JSON.stringify(patch)}`); }}
      reorderProjects={(from, to) => {
        const next = projects().slice();
        const [item] = next.splice(from, 1);
        if (item) next.splice(to, 0, item);
        projects.set(next);
        note(`reorder:${from}:${to}`);
      }}
      onListActive={() => note("active")} resetMobileRows={() => note("reset")}
      markAllRead={() => note("read")} openNewSessionDraft={() => note("new-chat")}
      footer={showSheetFooter(state()) ? {
        instanceLabel: state() === "footer" ? "Fixture runtime" : null,
        onOpenInstances: () => note("instances"), onOpenSettings: () => note("settings"), onOpenScheduled: () => note("scheduled"),
        onOpenArchive: () => note("archive"), onOpenUsage: () => note("usage"), onOpenSourceBoard: () => note("source-board"),
        onOpenOverview: state() === "footer" ? () => note("overview") : undefined, onOpenUpdate: state() === "footer" ? () => note("update") : undefined,
      } : undefined} />
  );
  return <View testID="fixture" class="self-start gap-2 bg-background p-4">
    <View class="flex-row flex-wrap gap-1">
      {mobileSessionsStates.map((item) => <Button testID={`sheet-state-${item}`} variant="ghost" size="xs" onPress={() => select(item)}><Text>{item}</Text></Button>)}
    </View>
    <View testID="sheet-frame" style={{ width: state() === "rtl" ? 300 : 390, height: 555 }}>
      <If when={sheetVariant(state()) === "drawer"} else={sheet("sidebar")}>{sheet("drawer")}</If>
    </View>
  </View>;
}
