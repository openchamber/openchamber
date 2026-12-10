import { Text, View } from "nsh";

import { BusyDots } from "../../src/ui/busy-dots";

export function BusyDotsFixture() {
  return (
    <View testID="fixture" class="self-start p-4 bg-background text-foreground antialiased">
      <Text testID="line" accessibilityLabel="Working" class="text-[13.5px] leading-[20px] text-muted-foreground">
        Working
        <BusyDots testID="dots" />
      </Text>
    </View>
  );
}
