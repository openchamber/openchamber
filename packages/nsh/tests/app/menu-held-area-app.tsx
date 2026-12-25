import { installScreenProviders } from "./screen-providers";
import { mount, signal, Text, View } from "nsh";

import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { AppShell } from "../../src/app/shell";
import { bridgePackagesUi } from "../../src/state/app-bridges";
import { ContextMenu, ContextMenuItem } from "../../src/ui/context-menu";
import { Dialog, DialogContent } from "../../src/ui/dialog/dialog";
import { DropdownMenu, DropdownMenuItem } from "../../src/ui/dropdown-menu/dropdown-menu";

const DIRECTORY = "/work/alpha";
installScreenProviders(DIRECTORY);
useDirectoryStore.setState({ currentDirectory: DIRECTORY });
// SAFETY: the shell reads only id, path and label of a project entry.
useProjectsStore.setState({ projects: [{ id: "alpha", path: DIRECTORY, label: "Alpha" }] as never, activeProjectId: "alpha" });
useUIStore.setState({ isSidebarOpen: true, isMobile: false, contextPanelByDirectory: {}, contextSurfaceZones: {} });

const dialogOpen = signal(false);
const behind = signal(0);

function Counter(props: { id: string }) {
  const presses = signal(0);
  return (
    <View testID={props.id} role="button" class="h-8 w-40" onPress={() => presses.update((count) => count + 1)}>
      <Text>{`${props.id}:${presses()}`}</Text>
    </View>
  );
}

const menu = (id: string, modal?: boolean) => (
  <DropdownMenu modal={modal} trigger={<View testID={id} role="button" class="h-8 w-40"><Text>{id}</Text></View>}>
    <DropdownMenuItem testID={`${id}-item`} label={`${id} item`} />
  </DropdownMenu>
);

const center = () => (
  <View class="h-full flex-row flex-wrap content-start items-start gap-2 p-2">
    {menu("first")}
    <View class="w-60" />
    {menu("second")}
    {menu("loose", false)}
    <ContextMenu trigger={<View testID="row" class="h-8 w-40"><Text>row</Text></View>}>
      <ContextMenuItem testID="row-item" label="row item" />
    </ContextMenu>
    <View class="absolute end-4 bottom-4"><Counter id="page" /></View>
    <View testID="open-dialog" role="button" class="h-8 w-40" onPress={() => dialogOpen.set(true)}><Text>open dialog</Text></View>
    <Dialog open={dialogOpen()} onOpenChange={dialogOpen.set}>
      <DialogContent testID="dialog" class="h-[300px]">
        {menu("inside")}
        <View class="absolute end-4 bottom-4"><Counter id="field" /></View>
      </DialogContent>
    </Dialog>
  </View>
);

mount(() => {
  bridgePackagesUi();
  return (
    <View class="h-[800px] w-[1280px] flex-col bg-background" onPress={() => behind.update((count) => count + 1)}>
      <Text class="absolute">{`behind:${behind()}`}</Text>
      <View class="flex-1"><AppShell testID="shell" sidebar={<View class="pt-24"><Counter id="sidebar" /></View>} center={center()} /></View>
    </View>
  );
});
