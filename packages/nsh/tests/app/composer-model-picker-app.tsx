import "../../src/host/install";

import { mount, Text, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { modelControlsSeed } from "../../src/ui/model-controls.states";
import { fixtureCatalog } from "../../harness/model-catalog";
import { select } from "../../src/state/bind";
import { installScreenProviders } from "./screen-providers";
import { bridgeThemes } from "../../src/state/theme-bridge";

const PROJECT = "/work/app";

// As in the app, the project's folder is current. Without one, the home folder's late answer
// becomes current and the config store drops the models set below. It comes first because
// changing the folder clears them too.
useDirectoryStore.setState({ currentDirectory: PROJECT, isHomeReady: true });
useConfigStore.setState(JSON.parse(JSON.stringify({
  ...modelControlsSeed,
  providers: fixtureCatalog(modelControlsSeed.providers),
})));
useUIStore.setState({
  isMobile: false,
  isModelSelectorOpen: false,
  favoriteModels: [{ providerID: "openai", modelID: "gpt-5.5-mini" }],
  recentModels: [{ providerID: "anthropic", modelID: "claude-opus-5-5" }],
  hiddenModels: [],
});
useProjectsStore.setState({ projects: [{ id: "p1", path: PROJECT, label: "App" }], activeProjectId: "p1" });
useSessionUIStore.setState((state) => ({
  newSessionDraft: { ...state.newSessionDraft, open: true, target: "project", selectedProjectId: "p1", directoryOverride: PROJECT },
}));

const ui = select(useUIStore, (state) =>
  `${state.settingsPage}:${state.isSettingsDialogOpen}:${state.settingsProvidersConnectRequested}:${state.isModelSelectorOpen}`);

installScreenProviders(PROJECT);
bridgeThemes();
mount(() => (
  <View class="flex-1 bg-background px-6">
    <ComposerHost sessionId={null} directory={PROJECT} draft testID="composer-host" />
    <Text testID="probe-ui" accessibilityLabel={ui()}>{ui()}</Text>
  </View>
));
