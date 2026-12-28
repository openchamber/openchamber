import { messages, shell } from "./side-search-native";

import { mount, Text, View } from "nsh";

import { probe } from "../../harness/probe";

import { useUIStore } from "@/stores/useUIStore";

import { BtwMessages } from "../../src/app/btw/LiveBtwBody";
import { createSideSearch } from "../../src/app/btw/side-search";
import { createSideTranscript } from "../../src/app/btw/side-session";
import { createChatSearch } from "../../src/app/chat/chat-search";
import { redirectKeyToComposer, setComposerKeyRedirect, setPinnedKeyRedirect } from "../../src/app/composer/composer-key-redirect";
import { forgetPressedSurface } from "../../src/host/pressed-surface";
import { initializeLocale } from "../../src/lib/i18n";
import { typedKey } from "../../src/lib/typing-keys";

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

const column = { tailReserve: () => 0, floor: () => null, waiting: () => false, onAtEndChange: () => undefined };

function SideChat() {
  const store = createSideTranscript(true, shell.id, null, false);
  const search = createSideSearch(store, shell.id, "/work/app", "side");
  return (
    <View class="min-h-0 flex-1 flex-col" focusable={false} {...search.surface}>
      <BtwMessages
        testID="side"
        store={store}
        requests={{ permissions: () => [], forms: () => [] }}
        sessionId={shell.id}
        directory="/work/app"
        working={false}
        column={column}
        refetch={async () => undefined}
        onView={search.onView}
        onUserScroll={search.onUserScroll}
        history={search.history}
        overlay={search.bar}
      />
    </View>
  );
}

const typesInto = (column: string) => () => {
  probe(`typed:${column}`)();
  return true;
};
setComposerKeyRedirect({ takes: typesInto("main"), wants: () => true, shows: () => "session", add: () => undefined, replaces: () => undefined });
setPinnedKeyRedirect(shell.id, { takes: typesInto("side"), wants: () => true });

mount(() => (
  <View class="flex-1 flex-row bg-background" onTouchStartCapture={forgetPressedSurface}>
    <View testID="outside" class="w-[80px]" onPress={() => undefined}><Text>Outside</Text></View>
    <View testID="type-a" class="w-[80px]" onPress={() => redirectKeyToComposer(typedKey("a", false))}><Text>Type</Text></View>
    <MainChat />
    <View class="flex-1">
      <SideChat />
    </View>
  </View>
));
