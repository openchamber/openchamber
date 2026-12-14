import "../../src/host/install";

import { host, mount, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { ChatScreen } from "../../src/chat/ChatScreen";
import { initializeLocale } from "../../src/lib/i18n";
import { fixtureSource } from "../../src/sources/transcript-source";
import { Button } from "../../src/ui/button";

void initializeLocale();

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
      <ChatScreen source={fixtureSource({ dir: String(host.params.fixtures) })} />
    </View>
  );
}

mount(ShowMoreApp);
