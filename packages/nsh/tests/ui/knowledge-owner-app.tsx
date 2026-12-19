import { mount, host, View } from "nsh";

import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import "../../src/host/install";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { useKnowledgeOwner } from "../../src/app/context-panel/surfaces";
import { MobileWorkspaceDrawer } from "../../src/ui/mobile-workspace-drawer";
import { installFakeCapture } from "../helpers/fake-capture";

bridgeI18n();
if (host.params.capture === "on") installFakeCapture();

useProjectsStore.setState({ projects: [{ id: "repo", path: "/repo", label: "repo" }], activeProjectId: "repo" });
useSessionUIStore.setState({ currentSessionDirectory: "/repo" });

function App() {
  const knowledge = useKnowledgeOwner();
  return (
    <View class="h-[800px] w-[390px] bg-background">
      <MobileWorkspaceDrawer testID="drawer" open tab="notes" onTabChange={() => {}} onClose={() => {}} variant="drawer" directory="/repo" notesProps={knowledge()}
        registerPreviewBackHandler={() => {}} pendingChangesDiff={null} pendingChangesCommit={null} onOpenPlan={() => {}} onOpenReceivedPage={() => {}} />
    </View>
  );
}

mount(App);
