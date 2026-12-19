import { mount, signal, Text, untracked, View } from "nsh";

import { Button } from "../../src/ui/button";
import { Dialog, DialogContent, DialogTitle } from "../../src/ui/dialog/dialog";

const state = signal({ open: false, changes: 0 });
const change = (open: boolean) => state.set({ open, changes: untracked(state).changes + 1 });
let built = 0;

function Body() {
  built += 1;
  return <Text testID="build">{`build ${built}`}</Text>;
}

function App() {
  return (
    <View class="flex-1 bg-background">
      <Button testID="open" label="Open" onPress={() => change(true)} />
      <Dialog open={state().open}>
        <DialogContent>
          <DialogTitle>Unsaved changes</DialogTitle>
          <Body />
          <Button testID="change" label="Change" onPress={() => change(true)} />
          <Text>{`changes ${state().changes}`}</Text>
        </DialogContent>
      </Dialog>
    </View>
  );
}

mount(App);
