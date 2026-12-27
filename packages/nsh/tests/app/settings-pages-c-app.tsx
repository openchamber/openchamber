import "../../src/host/install";

import { host, mount, signal, Storage, Text, View } from "nsh";

import { useProjectsStore } from "@/stores/useProjectsStore";
import { getSettingsSnippetsStore } from "@/stores/useSnippetsStore";
import { useUIStore } from "@/stores/useUIStore";

import { SETTINGS_PAGES } from "../../src/app/settings-pages";
import { pluginPage } from "../../src/app/settings-pages/plugins-host";
import { settingsTargetHost } from "../../src/app/settings-pages/settings-target";
import { emitToPackagesUi } from "../../src/host/window";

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

const FILES = ["one", "two"].map((name) => ({ id: `file-${name}`, fileName: `${name}.ts`, absolutePath: `${PROJECT_B}/.opencode/plugins/${name}.ts`, scope: "project", kind: "file", switchState: "on" }));
const ENTRIES = ["left", "right"].map((name) => ({ id: `entry-${name}`, spec: `./${name}.js`, scope: "project", parsedKind: "path", options: { name }, switchState: "on", sourcePath: `${PROJECT_B}/.opencode/opencode.json` }));

function answerPluginRequests() {
  const writes: string[] = [];
  const contents = new Map(FILES.map((file) => [file.id, `// ${file.fileName}`]));
  let finishFirst = () => {};
  const first = new Promise<void>((resolve) => { finishFirst = resolve; });
  globalThis.fetch = async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid").pathname;
    const id = path.split("/").at(-1) ?? "";
    const reply = <Body,>(body: Body) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    if (path.startsWith("/api/config/plugins/") && (init?.method === "PUT" || init?.method === "PATCH")) {
      const body = JSON.parse(String(init.body));
      writes.push(`${id} ${body.content ?? JSON.stringify(body.options)}`);
      Storage.setItem("plugin-writes", JSON.stringify(writes));
      if (writes.length === 1) await first;
      if (body.content !== undefined) contents.set(id, body.content);
      const entry = ENTRIES.find((item) => item.id === id);
      if (entry) entry.options = body.options;
      return reply({ success: true });
    }
    if (path === "/api/config/settings") return reply({ projects: useProjectsStore.getState().projects, activeProjectId: "a" });
    if (path === "/api/config/plugins") return reply({ entries: ENTRIES, files: FILES });
    if (contents.has(id)) return reply({ id, content: contents.get(id) });
    return reply({});
  };
  return finishFirst;
}

function SavesScenario() {
  const Plugins = SETTINGS_PAGES.plugins;
  const finishFirst = answerPluginRequests();
  return (
    <View class="flex-1">
      <View role="button" testID="finish-first" onPress={finishFirst}><Text>Finish the first save</Text></View>
      <View role="button" testID="ask-to-add" onPress={() => emitToPackagesUi("openchamber:settings-open-plugin-add")}><Text>Ask to add</Text></View>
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

mount(() => (scenario === "target" ? <TargetScenario /> : scenario === "confirm" ? <ConfirmScenario /> : scenario === "saves" ? <SavesScenario /> : <PluginsScenario />));
