import { effect, keymap, mount, signal, Text, View } from "nsh";

import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { ProjectPicker, WorktreeCreator } from "../../src/app/projects/lazy-dialogs";
import { EngineLayer } from "../../src/web/page/start/engine-part";
import { installScreenProviders } from "./screen-providers";

const DIRECTORY = "/work/app";
const project = { id: "p1", path: DIRECTORY, label: "App" };
const nativeFetch = globalThis.fetch;

globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.includes("/api/")) return nativeFetch(input, init);
  return new Response(JSON.stringify({ error: "not found" }), { status: 404, headers: { "content-type": "application/json" } });
};

installScreenProviders(DIRECTORY);
useProjectsStore.setState({ projects: [project], activeProjectId: project.id });
useUIStore.setState({ isMobile: false });

const picker = signal(false);
const creator = signal(false);
const neighbour = signal(0);

function App() {
  effect(() => keymap.bind("f6", () => neighbour.update((count) => count + 1), { when: "always", overFocused: true }));
  effect(() => keymap.bind("f7", () => picker.set(true), { when: "always" }));
  effect(() => keymap.bind("f8", () => creator.set(true), { when: "always" }));
  return (
    <View class="h-full w-full bg-background">
      <EngineLayer>
        {() => <>
          <ProjectPicker testID="add-project" open={picker()} onOpenChange={picker.set} />
          <WorktreeCreator testID="new-worktree" open={creator()} project={project} onOpenChange={creator.set} />
        </>}
        {() => neighbour() ? <Text testID="neighbour">{`neighbour ${neighbour()}`}</Text> : null}
      </EngineLayer>
    </View>
  );
}

mount(App);
