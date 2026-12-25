import "../../src/host/install";
import { installScreenProviders } from "./screen-providers";

import { mount, signal, Text, View } from "nsh";

import { useGitStore } from "@/stores/useGitStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { MobileShellView } from "../../src/app/mobile-shell/MobileShellView";
import { bridgePackagesUi } from "../../src/state/app-bridges";
import { Button } from "../../src/ui/button";

const CHAT = "/work/beta/second";

installScreenProviders(CHAT);

const gitFolder = (isGitRepo: boolean) => ({ isGitRepo, status: null, lastStatusFetch: Date.now() });

function App() {
  bridgePackagesUi();
  useProjectsStore.setState({
    projects: [{ id: "p1", path: "/work/alpha", label: "Alpha" }, { id: "p2", path: "/work/beta", label: "Beta" }],
    activeProjectId: "p1",
  });
  // SAFETY: the board reads only whether each folder is a repository.
  const directories = new Map([["/work/alpha", gitFolder(true)], ["/work/beta", gitFolder(false)], [CHAT, gitFolder(true)]]) as never;
  useGitStore.setState({
    directories,
    nestedReposByRoot: new Map([
      ["/work/alpha", { repositories: [], completeness: "complete" as const }],
      ["/work/beta", { repositories: ["/work/beta/first", CHAT], completeness: "complete" as const }],
    ]),
  });
  const active = signal("p1");
  return (
    <View class="h-[760px] w-[390px]">
      <Text>{`active:${active()}`}</Text>
      <Button testID="activate-beta" label="activate beta" onPress={() => { useProjectsStore.setState({ activeProjectId: "p2" }); active.set("p2"); }} />
      <MobileShellView testID="ms" sessionId="b1" directory={CHAT} workspaceDirectory={CHAT}
        onSelectSession={() => undefined} onNewSession={() => undefined} onProjectChange={() => undefined}
        center={() => <Text>center</Text>} />
    </View>
  );
}

mount(App);
