import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";
import { Transcript } from "openchamber-native";

import { useGuestInstallRequestStore } from "@/lib/guests/install-request";
import { useUIStore } from "@/stores/useUIStore";

import { ChatPartText } from "../../src/chat/part-text";
import { ReplyLinks } from "../../src/chat/reply-links";

globalThis.fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://127.0.0.1");
  if (url.pathname === "/api/fs/stat") return Response.json({ exists: url.searchParams.get("path") === "/project/src/api/client.ts" });
  return new Response(null, { status: 404 });
};

const session = Transcript.openFixture("tests/fixtures/transcript-links");
const settled = signal(false);
const did = signal("nothing");
useUIStore.setState({ openContextFile: (directory, path) => did.set(`opened ${path} of ${directory}`) });
useGuestInstallRequestStore.subscribe(({ request }) => { if (request) did.set(`install ${request.source}`); });

const blocks = {
  sessionId: () => session.id,
  directory: () => "/project",
  messageOf: () => "msg",
  revision: () => 0,
  answers: { answerOf: () => null, send: async () => undefined },
};
const links = { press: ({ url }: { url: string }) => did.set(`link ${url}`), directory: () => "/project", namesItself: (url: string) => !url.startsWith("http") };

mount(() => (
  <ReplyLinks.Provider value={links}>
    <View class="flex-1 bg-background">
      <View testID="settle" onPress={() => settled.set(true)}><Text>Settle</Text></View>
      <Text testID="did">{did()}</Text>
      <View testID="reply" style={{ width: 720 }}>
        <ChatPartText partId="part-links" variant="assistant" uiBlocks={{ blocks, settled }} />
      </View>
    </View>
  </ReplyLinks.Provider>
));
