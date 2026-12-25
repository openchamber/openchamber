import "../../src/host/install";

import { host, mount, Text, View } from "nsh";

import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { DraftColumn } from "../../src/app/draft/DraftColumn";
import { select } from "../../src/state/bind";
import { installScreenProviders } from "./screen-providers";
import { bridgeThemes } from "../../src/state/theme-bridge";

const PROJECT = "/work/app";
installScreenProviders(PROJECT);
bridgeThemes();

useProjectsStore.setState({ projects: [{ id: "p1", path: PROJECT, label: "App" }, { id: "p2", path: "/work/other", label: "Other" }], activeProjectId: "p1" });
useUIStore.setState({ permissionDefaultMode: "ask" });
useSessionUIStore.setState((state) => ({
  newSessionDraft: host.params.case === "chats"
    ? { ...state.newSessionDraft, open: true, target: "chat", selectedProjectId: null, directoryOverride: null }
    : { ...state.newSessionDraft, open: true, target: "project", selectedProjectId: "p1", directoryOverride: PROJECT },
}));

const draft = select(useSessionUIStore, (state) => state.newSessionDraft);
// As the test build's AppRoot passes it: the shell's own directory, not the draft's.
const directory = () => PROJECT;
const probe = () => {
  const shown = draft();
  return `${shown.target}:${shown.directoryOverride ?? "-"}:${shown.permissionMode ?? "-"}`;
};

mount(() => (
  <View class="flex-1 bg-background">
    <DraftColumn draft={draft} effectiveDirectory={directory}>
      <ComposerHost sessionId={null} directory={directory()} draft testID="composer-host" />
    </DraftColumn>
    <Text testID="probe-draft" accessibilityLabel={probe()}>{probe()}</Text>
  </View>
));
