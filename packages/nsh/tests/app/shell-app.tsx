import "../../src/host/install";

import { host, mount, signal, Storage, Text, View } from "nsh";

import { useReceivedPagesStore } from "@/components/chat/sharePages/received/receivedPagesStore";
import { ensureSharedSetupTrusted } from "@/lib/sharedTrustConfirmation";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { AppShell } from "../../src/app/shell";
import { bridgePackagesUi } from "../../src/state/app-bridges";
import { setup } from "../../src/ui/project-settings-panel.states";
import { CALLS_KEY, DIRECTORY, PROJECT_LABEL, SESSION_A, SESSION_B, TITLE_A, TITLE_B } from "./shell-keys";

const calls: string[] = [];
const call = (entry: string) => {
  calls.push(entry);
  void Storage.setItem(CALLS_KEY, JSON.stringify(calls));
};

const session = (id: string, title: string) => ({ id, title, directory: DIRECTORY, time: { created: 1, updated: 1 } });

// SAFETY: the shell reads only id, title and directory of a session; the rest of Session stays out of the fixture.
useGlobalSessionsStore.setState({ activeSessions: [session(SESSION_A, TITLE_A), session(SESSION_B, TITLE_B)] as never, archivedSessions: [] });
// SAFETY: the shell reads only id, path and label of a project entry.
useProjectsStore.setState({ projects: [{ id: "p1", path: DIRECTORY, label: PROJECT_LABEL }] as never, activeProjectId: "p1" });

const selected = host.params.empty === "true" ? null : SESSION_A;
useSessionUIStore.setState({ currentSessionId: selected, currentSessionDirectory: selected ? DIRECTORY : null });

const ui = useUIStore.getState();
useUIStore.setState({
  isSidebarOpen: true,
  isMobile: false,
  workStatusPanelVisible: false,
  workStatusPanelEnabled: false,
  workStatusPanelFits: true,
  workStatusOverlayOpen: false,
  setWorkStatusPanelEnabled: (enabled: boolean) => { call(`work-enabled:${enabled}`); ui.setWorkStatusPanelEnabled(enabled); },
  setWorkStatusOverlayOpen: (open: boolean) => { call(`work-overlay:${open}`); ui.setWorkStatusOverlayOpen(open); },
  openContextSurface: (directory: string, mode: Parameters<typeof ui.openContextSurface>[1]) => { call(`open:${directory}:${mode}`); ui.openContextSurface(directory, mode); },
});

const waitingPage: ReturnType<typeof useReceivedPagesStore.getState>["waitingForAnswer"][number] = {
  receivedId: "p1", shareId: "p1", host: "pages.example.org", status: "open", kind: "ui", wantsAnswer: true, expiresAt: null, attemptsLeft: null,
  opened: true, title: "Quarterly budget", answer: null, via: "account", sender: { label: "Camille", contact: "confirmed" }, createdAt: 1,
};

const chromeReady = signal(host.params.waiting !== "true");

function Button(props: { id: string; onPress: () => void }) {
  return <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}><Text>{props.id}</Text></View>;
}

mount(() => { bridgePackagesUi(); return (
  <View class="h-[800px] w-[1280px] flex-col bg-background">
    <View class="flex-row gap-2">
      <Button id="edge-peek-off" onPress={() => useUIStore.getState().setSidebarEdgePeekEnabled(false)} />
      <Button id="close-sidebar" onPress={() => useUIStore.getState().setSidebarOpen(false)} />
      <Button id="chrome-ready" onPress={() => chromeReady.set(true)} />
      <Button id="select-b" onPress={() => useSessionUIStore.setState({ currentSessionId: SESSION_B })} />
      <Button id="clear-session" onPress={() => useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null })} />
      <Button id="clear-directory" onPress={() => useDirectoryStore.setState({ currentDirectory: "" })} />
      <Button id="hide-surface" onPress={() => useUIStore.setState({ contextRailHiddenSurfaces: ["browser"] })} />
      <Button id="page-waits" onPress={() => useReceivedPagesStore.setState({ pages: [waitingPage], waitingForAnswer: [waitingPage] })} />
      <Button id="page-answered" onPress={() => useReceivedPagesStore.setState({ waitingForAnswer: [] })} />
      <Button id="request-shared-trust" onPress={() => {
        void ensureSharedSetupTrusted({ id: "p1", path: DIRECTORY }, {
          ...setup,
          trust: { hash: "untrusted", trusted: false },
          shared: {
            ...setup.shared,
            status: "ok",
            projectActions: [{ id: "dev", name: "Development server", command: "npm run dev", icon: null }],
          },
        }).then((trusted) => call(`trusted:${trusted}`));
      }} />
    </View>
    <View class="flex-1">
      <AppShell
        testID="shell"
        chromeReady={chromeReady}
        sidebar={<Text testID="slot-sidebar">Sidebar slot</Text>}
        center={<><View testID="window-edge" class="absolute start-0 top-20 h-10 w-2" /><Text testID="slot-center">Center slot</Text></>}
        contextPanel={<Text testID="slot-panel">Panel slot</Text>}
        contextPanels={host.params.zones === "true" ? () => null : undefined}
      />
    </View>
  </View>
); });
