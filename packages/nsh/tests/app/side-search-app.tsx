import { messages, shell } from "./side-search-native";

import { mount, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { SideMessages } from "../../src/app/btw/LiveBtwBody";
import { createChatSearch } from "../../src/app/chat/chat-search";
import { forgetPressedSurface } from "../../src/host/pressed-surface";
import { initializeLocale } from "../../src/lib/i18n";

void initializeLocale();
useUIStore.setState({ messageSearchEnabled: true });

const firstAnswer = messages.find((message) => message.role === "assistant")?.id;
globalThis.fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid");
  if (url.pathname !== "/api/openchamber/message-search") return new Response("{}", { status: 500 });
  const hits = url.searchParams.get("q") !== "renderer" ? [] : [{
    sessionId: shell.id, sessionTitle: "Side", directory: "/work/app", id: firstAnswer, role: "assistant", createdAt: 1, matchCount: 3, snippet: "renderer",
  }];
  return new Response(JSON.stringify({ status: "ok", hits, next: null, index: null }), { status: 200 });
};

function MainChat() {
  const search = createChatSearch({
    sessionId: () => "ses_main",
    active: () => true,
    scrollNode: { showSearchMatch: () => () => undefined, paintSearchHighlights: () => undefined },
    onTakeViewport: () => undefined,
    testID: "main-search",
  });
  return (
    <View testID="main" class="relative flex-1" {...search.surface}>
      <View testID="main-body" class="h-[200px]" onPress={() => undefined}><Text>Main chat</Text></View>
      {search.bar}
    </View>
  );
}

mount(() => (
  <View class="flex-1 flex-row bg-background" onTouchStartCapture={forgetPressedSurface}>
    <View testID="outside" class="w-[80px]" onPress={() => undefined}><Text>Outside</Text></View>
    <MainChat />
    <View class="flex-1">
      <SideMessages testID="side" fill search sessionId={shell.id} directory="/work/app" boundaryMessageID={null} working={false} />
    </View>
  </View>
));
