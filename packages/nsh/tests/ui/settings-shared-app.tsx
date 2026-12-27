import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { Dialog, DialogContent, DialogTitle } from "../../src/ui/dialog/dialog";
import { NumberInput } from "../../src/ui/number-input/number-input";
import { revealSettingsAnchor } from "../../src/ui/settings-anchors";
import { SettingsAddCard, SettingsCardSearch } from "../../src/ui/settings-cards";

function App() {
  const found = signal("not asked");
  const query = signal("");
  const count = signal(3);
  const open = signal(false);
  return (
    <View class="h-full w-full bg-background text-foreground">
      <View testID="reveal" role="button" onPress={() => found.set(String(revealSettingsAnchor("plugins.create")))}><Text>{`found:${found()}`}</Text></View>
      <SettingsAddCard testID="add" label="Add plugin" settingsItem="plugins.create" onClick={() => {}} />
      <SettingsCardSearch testID="search" value={query()} onChange={(value) => query.set(value)} placeholder="Search" />
      <Text>{`query:${query()}`}</Text>
      <View testID="open" role="button" onPress={() => open.set(true)}><Text>{`open:${open()}`}</Text></View>
      <Dialog open={open()} onOpenChange={(next) => open.set(next)}>
        <DialogContent>
          <DialogTitle>Number</DialogTitle>
          <NumberInput testID="number" label="Number" value={count()} onValueChange={(value) => count.set(value)} />
        </DialogContent>
      </Dialog>
    </View>
  );
}

mount(App);
