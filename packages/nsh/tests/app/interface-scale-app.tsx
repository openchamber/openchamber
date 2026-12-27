import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";
import { Input, Popover } from "nsh/base";

import { useUIStore } from "@/stores/useUIStore";

import { followInterfaceScale } from "../../src/app/interface-scale";
import { ChatPartText } from "../../src/chat/part-text";
import { MarkdownContent } from "../../src/ui/markdown-renderer-impl";
import { InChatText, rem } from "../../src/ui/root-size";

const open = signal(false);
const chatMenu = signal(false);
const markdown = (name: string) => `${name}base\n\n10. ${name}ten\n\n- ${name}dot\n\n- [ ] ${name}task\n\n#### ${name}head\n\n| ${name}cell |\n| --- |\n| x |`;
followInterfaceScale();

mount(() => host.params.case === "markdown" ? (
  <View class="w-[800px]">
    <InChatText.Provider value>
      <View class="group/chat-text">
        <ChatPartText partId="" variant="assistant" pending={{ text: markdown("reply"), files: [] }} />
        <MarkdownContent variant="tool" content={markdown("tool")} />
      </View>
    </InChatText.Provider>
    <MarkdownContent variant="tool" content={markdown("file")} />
    <Text testID="chat-200" onPress={() => useUIStore.getState().setChatFontSize(200)}>chat 200</Text>
  </View>
) : (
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
    <View class="group/chat-text">
      <Text class="text-[13.5px] leading-[20px]">chat words</Text>
      <Text class="text-[14px] leading-[23px]">chat prose</Text>
      <Text class="text-sm">chat fixed</Text>
      <Text testID="open-chat-menu" onPress={() => chatMenu.set(true)}>open chat menu</Text>
      <Popover open={chatMenu()} onOpenChange={({ open: next }) => chatMenu.set(next)} trigger={<Text>chat anchor</Text>}>
        <Text testID="chat-menu-item" class="text-[13.5px] leading-[20px]">item words</Text>
      </Popover>
    </View>
    <Text testID="chat-130" onPress={() => useUIStore.getState().setChatFontSize(130)}>chat 130</Text>
    <Text testID="chat-100" onPress={() => useUIStore.getState().setChatFontSize(100)}>chat 100</Text>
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
