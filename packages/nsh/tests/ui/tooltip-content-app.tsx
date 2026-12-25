import { cleanup, mount, signal, Text, untracked, View } from "nsh";

import { Tooltip } from "../../src/ui/tooltip";

const alive = signal(0);
const built = signal(0);

function Card() {
  alive.set(untracked(alive) + 1);
  built.set(untracked(built) + 1);
  cleanup(() => alive.set(untracked(alive) - 1));
  return <Text testID="card">Card</Text>;
}

function Screen() {
  return (
    <View class="items-start p-40">
      <Tooltip content={<Card />}>
        <View testID="trigger" class="size-10" />
      </Tooltip>
      <Text>{`built ${built()} alive ${alive()}`}</Text>
    </View>
  );
}

mount(Screen);
