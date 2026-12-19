import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { RuntimeAPIs } from "@/lib/api/types";
import { sessionEvents } from "@/lib/sessionEvents";
import { useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { ProjectWorktreesSection } from "../../src/app/worktrees/project-worktrees-section";
import { useWorktreeTopology } from "../../src/app/worktrees/worktree-topology";
import { select } from "../../src/state/bind";
import { useHook } from "../../src/state/hooks/use-hook";
import { Button } from "../../src/ui/button";
import { WorktreesView } from "../../src/ui/worktrees-view";

const PROJECT = "/work/app";
const WORKTREE = "/work/trees/feature";
let reachable = false;
const listing = async () => {
  if (!reachable) throw new Error("offline");
  return [
    { path: PROJECT, branch: "main", head: "a", name: "app" },
    { path: WORKTREE, branch: "feature", head: "b", name: "feature" },
  ];
};
const git = {
  checkIsGitRepository: async () => true,
  listGitWorktrees: listing,
  worktree: { list: listing },
};
// SAFETY: the section and the topology read only these Git operations.
registerRuntimeAPIs({ git } as RuntimeAPIs);

const time = { created: 1, updated: 1 };
// SAFETY: deletion reads only id, parentID, directory and title of a session.
useGlobalSessionsStore.setState({
  activeSessions: [
    { id: "inside", title: "Inside", directory: `${WORKTREE}/packages`, time },
    { id: "elsewhere", title: "Elsewhere", directory: PROJECT, time },
    { id: "child", title: "Child", directory: PROJECT, parentID: "inside", time },
  ] as never,
  archivedSessions: [],
});
useConfigStore.setState({ isConnected: false });
const project = { id: "p1", path: PROJECT, label: "App" };
useProjectsStore.setState({ projects: [project], activeProjectId: "p1" });
useUIStore.setState({ worktreesPageProjectId: "p1" });

const deletion = signal("none");
sessionEvents.onDeleteRequest((request) => {
  deletion.set(`${request.mode} ${request.worktree?.branch} ${request.sessions.map((session) => session.id).sort().join(",")}`);
});

mount(() => {
  useHook(() => useWorktreeTopology());
  const known = select(useSessionUIStore, (state) => (state.availableWorktreesByProject.get(PROJECT) ?? []).map((worktree) => worktree.path).join(","));
  const discovery = select(useSessionUIStore, (state) => state.worktreeDiscoveryByProject.get(PROJECT) ?? "none");
  return (
    <View class="h-[700px] w-[900px] flex-col bg-background">
      <Text testID="known">{`known:${known()}`}</Text>
      <Text testID="discovery">{`discovery:${discovery()}`}</Text>
      <Text testID="deletion">{`deletion:${deletion()}`}</Text>
      <Button testID="connect" label="Connect" onPress={() => { reachable = true; useConfigStore.setState({ isConnected: true }); }} />
      <View class="relative flex-1">
        <WorktreesView renderSection={(ref) => <ProjectWorktreesSection project={ref} testID="section" />} />
      </View>
    </View>
  );
});
