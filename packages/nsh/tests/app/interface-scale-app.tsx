import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";
import { Input, Popover } from "nsh/base";

import { useUIStore } from "@/stores/useUIStore";

import { followInterfaceScale } from "../../src/app/interface-scale";
import { rem } from "../../src/ui/root-size";

const open = signal(false);
followInterfaceScale();

mount(() => (
  <View class="h-[600px] w-[800px] text-[0.875rem] font-normal">
    <View testID="box" class="h-8 w-[2rem] p-1" />
    <View testID="fixed" class="h-[10px] w-[10px]" />
    <Text testID="text" class="text-sm">text</Text>
    <Text testID="plain">plain</Text>
    <Text testID="medium" class="font-medium">medium</Text>
    <Input testID="field" class="h-8 w-40" onChange={({ value }) => { if (value === "ab") useUIStore.getState().setFontSize(200); }} />
    <View class="@container w-[800px]"><View testID="wide-padding" class="px-[10px] @3xl:px-[40px]"><View testID="inside-wide" class="h-1 w-full" /></View></View>
    <Text testID="threshold">{800 >= rem(48) ? "wide" : "narrow"}</Text>
    <Text class="text-[13.5px] leading-[20px]">label</Text>
    <Text class="text-[12.5px] leading-[18px]">small</Text>
    <Text testID="size-130" onPress={() => useUIStore.getState().setFontSize(130)}>130</Text>
    <Text testID="size-200" onPress={() => useUIStore.getState().setFontSize(200)}>200</Text>
    <Text testID="size-100" onPress={() => useUIStore.getState().setFontSize(100)}>100</Text>
    <Text testID="size-900" onPress={() => useUIStore.getState().setFontSize(900)}>900</Text>
    <Text testID="strong" onPress={() => useUIStore.getState().setUiFontWeight("strong")}>strong</Text>
    <Text testID="open" onPress={() => open.set(true)}>open</Text>
    <Popover open={open()} onOpenChange={({ open: next }) => open.set(next)} trigger={<Text>anchor</Text>}>
      <View testID="overlay-box" class="h-8 w-8"><Text testID="overlay-text">inside</Text></View>
    </Popover>
  </View>
));
