import { installScreenProviders } from "./screen-providers";
import { mount, Storage, Text, View } from "nsh";

import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { ContextPanelScreen } from "../../src/app/context-panel";
import { AppShell } from "../../src/app/shell";
import { bridgePackagesUi } from "../../src/state/app-bridges";
import { select } from "../../src/state/bind";
import { registerMenuActions } from "../../src/testbuild/menu-actions";
import { DIRECTORY, OTHER_DIRECTORY, SESSION, SWITCHES_KEY } from "./menu-actions-keys";
installScreenProviders(DIRECTORY);

// SAFETY: the shell and the panel read only id, title and directory of a session.
useGlobalSessionsStore.setState({ activeSessions: [{ id: SESSION, title: "Chat", directory: DIRECTORY, time: { created: 1, updated: 1 } }] as never, archivedSessions: [] });
useSessionUIStore.setState({ currentSessionId: SESSION, currentSessionDirectory: DIRECTORY });
useDirectoryStore.setState({ currentDirectory: DIRECTORY });
// SAFETY: the shell and the project switch read only id, path and label of a project entry.
useProjectsStore.setState({ projects: [{ id: "alpha", path: DIRECTORY, label: "Alpha" }, { id: "beta", path: OTHER_DIRECTORY, label: "Beta" }] as never, activeProjectId: "alpha" });
useUIStore.setState({ isSidebarOpen: true, isMobile: false, contextPanelByDirectory: {}, contextSurfaceZones: {} });

const switches: string[] = [];
registerMenuActions({
  switchProject: (path) => {
    switches.push(path);
    void Storage.setItem(SWITCHES_KEY, JSON.stringify(switches));
  },
});

const activeProject = select(useProjectsStore, (state) => state.activeProjectId ?? "");

mount(() => {
  bridgePackagesUi();
  return (
  <View class="h-[800px] w-[1280px] flex-col bg-background">
    <Text testID="active-project">{`project:${activeProject()}`}</Text>
    <View class="flex-1">
      <AppShell
        testID="shell"
        sidebar={<Text testID="slot-sidebar">Sidebar slot</Text>}
        center={<Text testID="slot-center">Center slot</Text>}
        contextPanel={
          <ContextPanelScreen
            testID="panel"
            git={() => <Text testID="body-git">Git body</Text>}
            terminal={() => <Text testID="body-terminal">Terminal body</Text>}
            files={<Text testID="body-files">Files body</Text>}
          />
        }
      />
    </View>
  </View>
);
});
