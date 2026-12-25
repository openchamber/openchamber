import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { useSpacesStore, type SpaceMark } from "@/lib/spaces/spaces-store";
import { useConfigStore } from "@/stores/useConfigStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { bootLikeReact } from "../../src/app/boot";

globalThis.fetch = async () => new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });

const ID = "a1b2c3d4e5f6";
const FOLDER = `/spaces/${ID}/app`;
const mark = (projectDirectory: string | null): SpaceMark => ({ id: ID, name: "quick-falcon", state: "complete", projectDirectory, directory: projectDirectory ? FOLDER : null });

function App() {
  const active = signal("none");
  const catalogs = signal(0);
  bootLikeReact("app");
  const open = () => {
    useProjectsStore.setState({ projects: [{ id: "app", path: "/repo/app" }, { id: "other", path: "/repo/other" }], activeProjectId: "other", setActiveProjectIdOnly: (id) => active.set(id) });
    useSessionUIStore.setState({ currentSessionId: "ses_space", currentSessionDirectory: FOLDER });
    useConfigStore.setState({ activeDirectoryKey: FOLDER, loadProviders: async (options) => { if (options?.directory === FOLDER) catalogs.update((count) => count + 1); } });
    useSpacesStore.getState().applyMarks([mark(null)]);
  };
  return (
    <View class="h-[200px] w-[390px]">
      <View testID="open" class="h-6 w-20" onPress={open} />
      <View testID="name-project" class="h-6 w-20" onPress={() => useSpacesStore.getState().applyMarks([mark("/repo/app")])} />
      <Text>{`active:${active()}`}</Text>
      <Text>{`catalogs:${catalogs()}`}</Text>
    </View>
  );
}

mount(App);
