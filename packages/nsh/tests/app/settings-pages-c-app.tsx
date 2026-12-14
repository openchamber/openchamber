import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { useProjectsStore } from "@/stores/useProjectsStore";
import { getSettingsSnippetsStore } from "@/stores/useSnippetsStore";
import { useUIStore } from "@/stores/useUIStore";

import { SETTINGS_PAGES } from "../../src/app/settings-pages";
import { pluginPage } from "../../src/app/settings-pages/plugins-host";
import { settingsTargetHost } from "../../src/app/settings-pages/settings-target";

const PROJECT_A = "/work/a";
const PROJECT_B = "/work/b";
const scenario = String(host.params.scenario ?? "plugins");

useProjectsStore.setState({
  projects: [{ id: "a", path: PROJECT_A, label: "A" }, { id: "b", path: PROJECT_B, label: "B" }],
  activeProjectId: "a",
});
useUIStore.setState({ settingsProjectPath: PROJECT_B });

function Ping() {
  const pings = signal(0);
  return (
    <View role="button" testID="ping" onPress={() => pings.set(pings() + 1)}>
      <Text testID="pings">{String(pings())}</Text>
    </View>
  );
}

function PluginsScenario() {
  const Plugins = SETTINGS_PAGES.plugins;
  return (
    <View class="flex-1">
      <Ping />
      <Plugins testID="plugins-page" />
    </View>
  );
}

function TargetScenario() {
  const plugins = pluginPage();
  const library = settingsTargetHost("library");
  return (
    <View class="flex-1">
      <Text testID="plugins-directory">{plugins.configDirectory() ?? "none"}</Text>
      <Text testID="library-directory">{library.scopedDirectory()?.() ?? "none"}</Text>
    </View>
  );
}

function ConfirmScenario() {
  const library = settingsTargetHost("library");
  getSettingsSnippetsStore().getState().setEditorDraft({ name: "greeting", scope: "global", content: "unsaved" });
  return (
    <View class="flex-1">
      <Text testID="library-target">{library.target().directory ?? "global"}</Text>
      <View role="button" testID="choose-a" onPress={() => void library.choose("library", null, PROJECT_A)}><Text>Choose A</Text></View>
      {library.dialog}
    </View>
  );
}

mount(() => (scenario === "target" ? <TargetScenario /> : scenario === "confirm" ? <ConfirmScenario /> : <PluginsScenario />));
