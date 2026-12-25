import "../../src/host/install";
import { installScreenProviders } from "./screen-providers";

import { mount, platform, signal, Text, View } from "nsh";
import type { ArchivedSessions, GitByDirectory, OpencodeProjects } from "openchamber-native";

import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import { revealMachineCheckout } from "@/hooks/useMachineCheckoutNavigation";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { MobileShellView } from "../../src/app/mobile-shell/MobileShellView";
import { SidebarScreen, type SidebarNative } from "../../src/app/sidebar";
import type { SidebarSessions } from "../../src/app/sidebar/native-source";
import { bridgePackagesUi } from "../../src/state/app-bridges";

const PROJECTS = Array.from({ length: 40 }, (_, index) => ({ id: `p${index}`, path: `/work/place-${index}`, label: `Place ${index}` }));

installScreenProviders(PROJECTS[0].path);

mount(() => {
  bridgePackagesUi();
  const sessions = signal<SidebarSessions>({
    entries: PROJECTS.map(({ path }, index) => ({
      directory: path,
      items: [{ id: `s${index}`, title: `Task ${index}`, updated: 1, busy: false, projectId: "oc", directory: path, created: 1, cost: 0 }],
    })),
  });
  const native: SidebarNative = {
    connection: () => "fixture",
    sessions,
    git: signal<GitByDirectory>({ entries: [] }),
    archived: signal<ArchivedSessions>({ entries: [] }),
    opencodeProjects: signal<OpencodeProjects>({ loaded: false, items: [] }),
    selectedDirectory: () => null,
    loadPreview: async () => undefined,
    loadSessions: async () => [],
    loadGit: async () => undefined,
    loadChildren: async () => undefined,
    checkFolders: async (directories) => useFolderPresenceStore.setState({ missing: new Set(directories) }),
    loadOpencodeProjects: async () => undefined,
  };
  useProjectsStore.setState({ projects: PROJECTS, activeProjectId: "p0" });
  useSessionUIStore.setState({ currentSessionId: "s0" });
  const reveal = (index: number) => (
    <View testID={`reveal-${index}`} role="button" accessibilityLabel={`reveal-${index}`} onPress={() => revealMachineCheckout(PROJECTS[index], PROJECTS[index].path)}>
      <Text>{`reveal-${index}`}</Text>
    </View>
  );
  const phone = platform.os === "ios";
  return (
    <View class={phone ? "h-[700px] w-[390px]" : "h-[600px] w-[320px]"}>
      {reveal(20)}
      {reveal(30)}
      {phone
        ? <MobileShellView testID="ms" native={native} sessionId="s0" directory={PROJECTS[0].path} onSelectSession={() => undefined}
          onNewSession={() => undefined} onProjectChange={() => undefined} renderUpdate={() => null} center={() => <Text>center</Text>} />
        : <SidebarScreen testID="sb" native={native} />}
    </View>
  );
});
