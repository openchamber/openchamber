import { Text, View } from "nsh";

import { Icon } from "../ui/icon";
import { Composer, Header, Transcript } from "./chat";
import { ContextPanel } from "./context-panel";
import { session } from "./fixture";
import { Sidebar } from "./sidebar";

function DraftTargets() {
  return (
    <View class="h-7 flex-row items-center px-2">
      <View class="flex-row items-center gap-1.5">
        <Icon name="chat-4" class="text-muted-foreground" />
        <Text class="text-[13.5px] font-medium leading-[20px] text-foreground">Choose project</Text>
        <Icon name="arrow-down-s" class="text-foreground opacity-50" />
      </View>
      <View class="flex-1" />
      <View class="flex-row items-center text-[13.5px] leading-[20px]">
        <View role="button" accessibilityLabel="Session" accessibilityState={{ pressed: true }} class="h-7 justify-center rounded-[4px] px-0.5">
          <Text class="text-foreground">Session</Text>
        </View>
        <Text class="ml-[0.7px] text-muted-foreground-60">/</Text>
        <View role="button" accessibilityLabel="Lead" accessibilityState={{ pressed: false }} class="ml-[2.1px] h-7 justify-center rounded-[4px] px-0.5">
          <Text class="text-muted-foreground">Lead</Text>
        </View>
      </View>
    </View>
  );
}

export function ChatScreen() {
  return (
    <View class="h-[900px] w-[1440px] flex-row bg-background antialiased">
      <Sidebar sessions={[session.title]} selected={session.title} />
      <View class="flex-1">
        <Header title={session.title} />
        <View class="flex-1 flex-row">
          <View class="w-[806px]">
            <View class="flex-1">
              <Transcript />
            </View>
            <View class="pb-4">
              <Composer />
            </View>
          </View>
          <ContextPanel session />
        </View>
      </View>
    </View>
  );
}

export function HomeScreen() {
  return (
    <View class="h-[900px] w-[1440px] flex-row bg-background antialiased">
      <Sidebar sessions={[]} />
      <View class="flex-1">
        <Header />
        <View class="flex-1 flex-row">
          <View class="w-[806px] pt-[294px]">
            <View class="w-[720px] self-center pb-4">
              <Text class="text-center text-[30px] leading-[36px] tracking-[-0.75px] text-foreground">What are we working on?</Text>
              <View class="mt-[28px]">
                <DraftTargets />
              </View>
              <View class="mt-1.5">
                <Composer />
              </View>
            </View>
          </View>
          <ContextPanel session={false} />
        </View>
      </View>
    </View>
  );
}
