import { context, mount, signal, Storage, Text, View } from "nsh";

import { Dialog, DialogContent } from "../../src/ui/dialog/dialog";
import { MobileFullscreenSurface } from "../../src/ui/mobile-fullscreen-surface";
import { MobileOverlayPanel } from "../../src/ui/mobile-overlay-panel/mobile-overlay-panel";

const open = signal(false);
const Scope = context("");

function App() {
  return (
    <View class="flex-1 bg-background">
      <Scope.Provider value="scope">{() => (open() ? <Text testID="provider-body">provider</Text> : null)}</Scope.Provider>
      <Dialog open={open()}>
        {() => (open() ? <DialogContent><Text testID="dialog-body">dialog</Text></DialogContent> : null)}
      </Dialog>
      <MobileOverlayPanel open={open()} title="Panel" onClose={() => open.set(false)}>
        <Text testID="panel-body">panel</Text>
      </MobileOverlayPanel>
      <MobileFullscreenSurface open={open()} onClose={() => open.set(false)} ariaLabel="Surface">
        <Text testID="surface-body">surface</Text>
      </MobileFullscreenSurface>
    </View>
  );
}

mount(App);
setTimeout(() => open.set(true), 200);
setTimeout(() => Storage.setItem("opened", "yes"), 250);
