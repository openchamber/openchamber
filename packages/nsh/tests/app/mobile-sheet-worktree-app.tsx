import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { bridgePackagesUi } from "../../src/state/app-bridges";
import { MobileSessionsSheet } from "../../src/ui/mobile-sessions-sheet";

function App() {
  const draft = signal("none");
  let openNewWorktree: (projectId: string) => void = () => undefined;
  return (
    <View class="h-[800px] w-[390px]">
      <Text>{`draft:${draft()}`}</Text>
      <View testID="new-worktree" role="button" accessibilityLabel="new worktree" onPress={() => openNewWorktree("p1")}><Text>new worktree</Text></View>
      <MobileSessionsSheet variant="sidebar" open onOpenChange={() => undefined}
        projects={[{ id: "p1", path: "/work/alpha", label: "Alpha" }]}
        registerRowActions={(actions) => { openNewWorktree = actions.newWorktree; return () => undefined; }}
        openNewSessionDraft={(options) => draft.set(`${options?.selectedProjectId ?? "none"}:${options?.directoryOverride ?? ""}`)}
        renderProjectPicker={() => <View />}
        renderWorktreeDialog={(dialog) => <View testID="create" role="button" accessibilityLabel="create"
          onPress={() => { dialog.onOpenChange(false); dialog.onWorktreeCreated?.("/work/alpha-new", { id: "p1", path: "/work/alpha" }); }}><Text>create</Text></View>} />
    </View>
  );
}

mount(() => {
  bridgePackagesUi();
  return <App />;
});
