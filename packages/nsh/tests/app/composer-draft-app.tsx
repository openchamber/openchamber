import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { clearWorktreeBootstrapState, setWorktreeBootstrapState } from "@/lib/worktrees/worktreeBootstrap";
import { sessionEvents } from "@/lib/sessionEvents";
import { parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { DraftColumn } from "../../src/app/draft/DraftColumn";
import { select } from "../../src/state/bind";
import { Button } from "../../src/ui/button";
import { installScreenProviders } from "./screen-providers";
import { bridgeThemes } from "../../src/state/theme-bridge";

const PROJECT = "/work/app";
const WORKTREE = "/work/worktrees/app-fix";
installScreenProviders(PROJECT);
bridgeThemes();

useProjectsStore.setState({ projects: [{ id: "p1", path: PROJECT, label: "App" }, { id: "p2", path: "/work/other", label: "Other" }], activeProjectId: "p1" });
useUIStore.setState({ permissionDefaultMode: "ask" });
useSessionUIStore.setState((state) => ({
  newSessionDraft: host.params.case === "chats"
    ? { ...state.newSessionDraft, open: true, target: "chat", selectedProjectId: null, directoryOverride: null }
    : { ...state.newSessionDraft, open: true, target: "project", selectedProjectId: "p1", directoryOverride: PROJECT },
}));

const machine = (reach: "online" | "unreachable") => parseNodeMarks([{
  id: "abcdef012345", name: "Build server", hubName: "Laptop", state: "complete", reach,
  projects: [{ directory: "/nodes/abcdef012345/srv/gamma", path: "/srv/gamma", name: "Gamma" }],
}]) ?? [];
if (host.params.case === "machines") useNodesStore.getState().applyMarks(machine("online"));

const draft = select(useSessionUIStore, (state) => state.newSessionDraft);
// As the test build's AppRoot passes it: the shell's own directory, not the draft's.
const directory = () => PROJECT;
const startWorktree = () => {
  setWorktreeBootstrapState(WORKTREE, { status: "pending", error: null, updatedAt: 1 });
  useSessionUIStore.setState((state) => ({
    newSessionDraft: { ...state.newSessionDraft, directoryOverride: `${WORKTREE}/packages/web`, bootstrapPendingDirectory: WORKTREE },
  }));
};
const projectRequests = signal(0);
sessionEvents.onDirectoryRequest(() => projectRequests.set(projectRequests() + 1));
const probe = () => {
  const shown = draft();
  return `${shown.target}:${shown.directoryOverride ?? "-"}:${shown.permissionMode ?? "-"}`;
};

mount(() => (
  <View class="flex-1 bg-background">
    <DraftColumn draft={draft} effectiveDirectory={directory}>
      <ComposerHost sessionId={null} directory={directory()} draft testID="composer-host" />
    </DraftColumn>
    <Button testID="worktree-starts" label="Worktree starts" onPress={startWorktree} />
    <Button testID="worktree-ready" label="Worktree ready" onPress={() => clearWorktreeBootstrapState(WORKTREE)} />
    <View testID="machine-away" role="button" onPress={() => useNodesStore.getState().applyMarks(machine("unreachable"))}><Text>away</Text></View>
    <Text testID="probe-add-project" accessibilityLabel={String(projectRequests())}>{String(projectRequests())}</Text>
    <Text testID="probe-draft" accessibilityLabel={probe()}>{probe()}</Text>
  </View>
));
