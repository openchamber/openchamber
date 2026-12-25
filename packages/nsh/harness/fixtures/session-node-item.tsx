import { useProjectsStore } from "@/stores/useProjectsStore";
import { effect, host, keymap, signal, Text, View } from "nsh";

import { SessionNodeItem } from "../../src/ui/session-node-item";
import { childDirectory, fixtureExpansionKey, fixtureRowProps, rowContext, rowDirectory, rowID, rowWidth, sessionNodeItemStates } from "../../src/ui/session-node-item.states";
import type { SessionNodeItemProps } from "../../src/ui/session-node-item";
import type { RowState } from "../../src/ui/session-node-item.states";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { SettingsWindow } from "../../src/ui/settings-window";
import { probe } from "../probe";

const REFS = [118826, 42].map((number) => ({
  key: `acme/app#${number}`, icon: "record-circle" as const, label: `#${number}`, text: `#${number} Linked issue ${number}`, title: `Linked issue ${number}`, url: `https://github.com/acme/app/issues/${number}`,
}));
const PROJECT = { id: "fixture", label: "Fixture", path: rowDirectory };

function reactRowContext(state: RowState, meta: SessionNodeItemProps["secondaryMeta"]): SessionNodeItemProps["rowContext"] {
  return {
    timelineProject: rowContext(state) === "timeline-mixed" ? PROJECT : null,
    tooltipProjectLabel: PROJECT.label,
    tooltipBranchLabel: meta?.branchLabel ?? null,
    branchPlace: meta?.place ?? null,
    machineName: meta?.machineName ?? null,
    refLines: host.params.refs === "true" ? REFS : [], branchPrIconColor: undefined,
    primaryRef: host.params.refs === "true" ? REFS[0] : null, moreRefCount: host.params.refs === "true" ? 1 : 0, guestMarks: [],
  };
}

bridgeRuntimeAPIs();

function Row({ state }: { state: RowState }) {
  const props = fixtureRowProps(state);
  if (host.params.recent === "true" && state.id === "plain") {
    props.node.session.time.updated = Date.now() - 14 * 60_000;
  }
  const expanded = signal("open" in state);
  const editing = signal<string | null>("editing" in state ? state.id : null);
  const editingKey = signal(editing());
  const draft = signal<string>(state.title);
  const menu = signal<string | null>(null);
  const select = (id: string, directory: string | null) => probe(`select:${id}:${directory}`)();
  const pending = "waiting" in state;
  const failed = "failed" in state;
  return (
    <View testID={`${rowID(state)}-frame`} style={{ width: rowWidth(state), direction: "rtl" in state ? "rtl" : "ltr" }}>
      <SessionNodeItem {...props} testID={rowID(state)} rowContext={reactRowContext(state, props.secondaryMeta)}
        expandedParents={new Set(expanded() ? [fixtureExpansionKey(state)] : [])} toggleParent={(key) => {
          probe(`expand:${key}`)();
          expanded.set(!expanded());
        }}
        editingId={editing()} editingRowKey={editingKey()} editTitle={draft()}
        setEditingId={editing.set} setEditingRowKey={editingKey.set} setEditTitle={draft.set}
        handleSaveEdit={(value) => { probe(`rename:${value ?? draft()}`)(); editing.set(null); }}
        handleCancelEdit={() => editing.set(null)}
        openSidebarMenuKey={menu()} setOpenSidebarMenuKey={menu.set}
        handleSessionSelect={select}
        handleSessionDoubleClick={(id, title) => probe(`double:${id}:${title}`)()}
        liveState={{ isZombie: false, turnActivity: null, isStreaming: false, isFailed: failed, isAiRenaming: false, isSessionActionPending: false, hasPendingPermission: pending, hasPendingForm: false, needsAttention: false, showUnreadStatus: false, showStatusMarker: failed, showActivityDuration: false, waitingOnUser: pending }}
        onOpenBlockingRequest={(kind) => { if (kind === "permission") select(`${state.id}-child`, childDirectory); }}
      >
        <Text testID={`${rowID(state)}-child`}>Run the checks</Text>
      </SessionNodeItem>
    </View>
  );
}

export function SessionNodeItemFixture() {
  const settings = signal(false);
  useProjectsStore.setState({
    projects: host.params.projects === "2" ? [PROJECT, { id: "other", label: "Other", path: "/fixture/other" }] : [PROJECT],
  });
  effect(() => {
    if (host.params.recent === "true") return keymap.bind("mod+,", () => settings.set(true));
  });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sessionNodeItemStates.map((state) => <Row state={state} />)}
      {host.params.recent === "true" ? <View testID="row-preview-panel" class="absolute start-[600px] top-4 size-28" /> : null}
      {settings() ? <SettingsWindow open onOpenChange={settings.set} testID="row-settings" /> : null}
    </View>
  );
}
