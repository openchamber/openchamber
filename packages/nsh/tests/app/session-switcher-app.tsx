import { mount, signal, Storage, Text, View } from "nsh";
import type { GitByDirectory } from "openchamber-native";

import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { CommandPalette, SessionSwitcher, type SwitcherNative } from "../../src/app/session-switcher";
import type { SidebarSessions } from "../../src/app/sidebar/native-source";
import { installScreenProviders } from "./screen-providers";
import { BRANCH, CALLS_KEY, CHILD_TITLE, DIRECTORY, PROJECT_LABEL, ROOT_TITLE, SECOND_TITLE } from "./session-switcher-keys";
installScreenProviders(DIRECTORY);

const calls: string[] = [];
const call = (entry: string) => {
  calls.push(entry);
  void Storage.setItem(CALLS_KEY, JSON.stringify(calls));
};

const session = (id: string, title: string, time: Session["time"], parentID?: string): Session => {
  const value: Session = {
    id, title, projectID: "oc", directory: DIRECTORY, cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time,
  };
  if (parentID) value.parentID = parentID;
  return value;
};

const now = Date.now();
const ROOT = session("s1", ROOT_TITLE, { created: now - 5000, updated: now - 1000, idle: now - 1000, viewed: now - 4000 });
const CHILD = session("s2", CHILD_TITLE, { created: now - 3000, updated: now - 2000 }, "s1");
const SECOND = session("s3", SECOND_TITLE, { created: now - 9000, updated: now - 8000 });

useGlobalSessionsStore.setState({ activeSessions: [ROOT, CHILD, SECOND], archivedSessions: [] });
useProjectsStore.setState({ projects: [{ id: "p1", path: DIRECTORY, label: PROJECT_LABEL }], activeProjectId: "p1" });

const sessionUi = useSessionUIStore.getState();
useSessionUIStore.setState({
  currentSessionId: null,
  setCurrentSession: async (id: string | null, directory?: string | null) => {
    call(`select:${id}:${directory ?? ""}`);
    useSessionUIStore.setState({ currentSessionId: id, currentSessionDirectory: directory ?? null });
  },
  openNewSessionDraft: (options) => {
    call(`draft:${options?.selectedProjectId ?? ""}`);
    sessionUi.openNewSessionDraft(options);
  },
});

const ui = useUIStore.getState();
useUIStore.setState({
  isMobile: false,
  isCommandPaletteOpen: false,
  isSessionDropdownOpen: false,
  setCommandPaletteOpen: (open: boolean) => { call(`palette:${open}`); ui.setCommandPaletteOpen(open); },
  setSettingsDialogOpen: (open: boolean) => { call(`settings:${open}`); },
  setNewWorktreeDialogOpen: (open: boolean) => { call(`worktree-dialog:${open}`); },
});

const row = (id: string, title: string, busy: boolean, parentId?: string) => ({
  id, title, busy, updated: now, created: now, projectId: "oc", directory: DIRECTORY, cost: 0, parentId: parentId ?? null,
});
const native: SwitcherNative = {
  sessions: signal<SidebarSessions>({ entries: [{ directory: DIRECTORY, items: [row("s1", ROOT_TITLE, false), row("s2", CHILD_TITLE, true, "s1")] }] }),
  git: signal<GitByDirectory>({ entries: [{ directory: DIRECTORY, branch: BRANCH, clean: true, worktrees: [] }] }),
};

function Button(props: { id: string; onPress: () => void }) {
  return <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}><Text>{props.id}</Text></View>;
}

function App() {
  const mobileOpen = signal(false);
  return (
    <View class="h-[800px] w-[1000px] flex-col bg-background">
      <View class="flex-row gap-2">
        <Button id="open-mobile" onPress={() => mobileOpen.set(true)} />
        <Button id="open-palette" onPress={() => useUIStore.getState().setCommandPaletteOpen(true)} />
        <SessionSwitcher testID="desk" mobile={false} native={native} onSelectSession={(id) => call(`picked:${id}`)} onClose={() => call("desk-closed")}>
          <Button id="desk-trigger" onPress={() => undefined} />
        </SessionSwitcher>
      </View>
      <View class="relative flex-1">
        <SessionSwitcher
          testID="mob"
          mobile
          open={mobileOpen()}
          native={native}
          onSelectSession={(id) => call(`picked:${id}`)}
          onClose={() => { call("mob-closed"); mobileOpen.set(false); }}
        />
      </View>
      <CommandPalette native={native} onClose={() => call("palette-closed")} />
    </View>
  );
}

mount(() => <App />);
