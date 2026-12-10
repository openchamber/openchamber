import { Scroll, Text, View } from "nsh";
import { PopupOverlayScrollbar } from "../../src/ui/attached-overlay-scrollbar/attached-overlay-scrollbar";
import { alwaysShowScrollbars } from "../../src/ui/overlay-scrollbar/overlay-scrollbar";

export function AttachedOverlayScrollbarFixture() {
  alwaysShowScrollbars.set(true);
  return (
    <View testID="fixture" class="self-start p-4 bg-background">
      <PopupOverlayScrollbar class="w-52 h-48" barTestID="bar" thumbTestID="thumb" renderTarget={bindings => (
        <>
          <Text testID="header" class="h-8">Header</Text>
          <Scroll {...bindings} testID="target" class="flex-1 bg-surface-elevated">
            {Array.from({ length: 30 }, (_, index) => <Text testID={`line-${index + 1}`} class="h-6">{`Line ${index + 1}`}</Text>)}
          </Scroll>
        </>
      )} />
    </View>
  );
}
