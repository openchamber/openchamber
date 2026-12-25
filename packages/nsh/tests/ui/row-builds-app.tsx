import { mount, signal, Text, View } from "nsh";

import { MobileTwoLineLayout } from "../../src/ui/mobile-row-parts";
import { MobileSwipeActionsRow } from "../../src/ui/mobile-session-swipe";

const built = { actions: 0, second: 0 };

function Actions() {
  built.actions += 1;
  return <View testID="action" class="size-8" />;
}

function SecondLine() {
  built.second += 1;
  return <Text>second</Text>;
}

function App() {
  const revealed = signal(false);
  const shown = signal("");
  return (
    <View class="h-40 w-96">
      <MobileSwipeActionsRow testID="row" actionsWidth={96} actions={<Actions />} revealed={revealed()} onRevealedChange={revealed.set}>
        <MobileTwoLineLayout indent={0} chevron={null} firstLine={<Text>first</Text>} secondLine={<SecondLine />} />
      </MobileSwipeActionsRow>
      <View testID="reveal" class="size-8" onPress={() => revealed.set(!revealed())} />
      <View testID="count" class="size-8" onPress={() => shown.set(`actions ${built.actions} second ${built.second}`)} />
      <Text>{shown()}</Text>
    </View>
  );
}

mount(App);
