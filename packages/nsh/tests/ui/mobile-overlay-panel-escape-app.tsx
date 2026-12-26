import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { closeAllBackLayers } from "@/lib/mobileBackLayers";
import { shortcutRegistry } from "@/lib/shortcuts/registry";

import { ShortcutBridge } from "../../src/host/shortcut-bridge";
import { Dialog, DialogContent, DialogTitle } from "../../src/ui/dialog/dialog";
import { Input } from "../../src/ui/input/input";
import { MobileOverlayPanel } from "../../src/ui/mobile-overlay-panel/mobile-overlay-panel";

const panel = signal(false);
const upper = signal(false);
const dialog = signal(false);
const aborts = signal(0);

function App() {
  shortcutRegistry.register("abort_run", () => {
    aborts.set(aborts() + 1);
    return false;
  });
  return (
    <View class="h-full w-full bg-background">
      <ShortcutBridge />
      <Text testID="state">{`panel:${panel()} upper:${upper()} dialog:${dialog()} aborts:${aborts()}`}</Text>
      <View testID="open-panel" role="button" class="size-8" onPress={() => panel.set(true)} />
      <MobileOverlayPanel open={panel()} title="Lower" onClose={() => panel.set(false)}>
        <Input testID="search" accessibilityLabel="Search" />
        <View testID="open-upper" role="button" class="size-8" onPress={() => upper.set(true)} />
        <View testID="open-dialog" role="button" class="size-8" onPress={() => dialog.set(true)} />
      </MobileOverlayPanel>
      <MobileOverlayPanel open={upper()} title="Upper" onClose={() => upper.set(false)}>
        <Text>upper</Text>
        <View testID="close-all" role="button" class="size-8" onPress={closeAllBackLayers} />
      </MobileOverlayPanel>
      <Dialog open={dialog()} onOpenChange={(open) => dialog.set(open)}>
        <DialogContent>
          <DialogTitle>Over</DialogTitle>
          <Input testID="dialog-field" accessibilityLabel="Name" />
        </DialogContent>
      </Dialog>
    </View>
  );
}

mount(App);
