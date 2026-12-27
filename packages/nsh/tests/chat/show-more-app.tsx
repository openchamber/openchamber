import "../../src/host/install";

import { host, mount, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { followInterfaceScale } from "../../src/app/interface-scale";
import { ChatScreen } from "../../src/chat/ChatScreen";
import { initializeLocale } from "../../src/lib/i18n";
import { fixtureSource } from "../../src/sources/transcript-source";
import { Button } from "../../src/ui/button";

void initializeLocale();
followInterfaceScale();

function ShowMoreApp() {
  return (
    <View class="flex-1 bg-background">
      <Button
        testID="flip-collapsible"
        label="Flip collapsible prompts"
        onPress={() => {
          const store = useUIStore.getState();
          store.setCollapsibleUserMessages(!store.collapsibleUserMessages);
        }}
      />
      <Button testID="chat-150" label="Chat text 150%" onPress={() => useUIStore.getState().setChatFontSize(150)} />
      <View class="group/chat-text min-h-0 flex-1">
        <ChatScreen source={fixtureSource({ dir: String(host.params.fixtures) })} />
      </View>
    </View>
  );
}

mount(ShowMoreApp);
