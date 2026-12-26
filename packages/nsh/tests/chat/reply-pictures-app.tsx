import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";
import { Transcript } from "openchamber-native";

import { ChatPartText } from "../../src/chat/part-text";

const PICTURE = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAJElEQVR42mM4YWMzIIhh1OJRi0ctHrV41OJRi0ctHrV45FgMAGQL6C7Nm8rTAAAAAElFTkSuQmCC"), (character) => character.charCodeAt(0));

const requests = signal<string[]>([]);
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://127.0.0.1");
  requests.update((seen) => [...seen, url.pathname]);
  if (url.pathname.endsWith("/markdown-image-grants")) {
    const { sources, messageId }: { sources: string[]; messageId: string } = JSON.parse(String(init?.body));
    asked.update((seen) => [...seen, messageId]);
    return Response.json({
      results: sources.map((source) => source === "missing.png" ? { source, status: "missing" } : { source, status: "ready", path: `/project/${source}` }),
    });
  }
  if (url.pathname === "/api/fs/raw") return new Response(PICTURE, { headers: { "content-type": "image/png" } });
  return new Response(null, { status: 404 });
};

const session = Transcript.openFixture("tests/fixtures/transcript-pictures");
const settled = signal(false);
const recycled = signal("part-first");
const asked = signal<string[]>([]);
const blocks = {
  sessionId: () => session.id,
  directory: () => "/project",
  messageOf: (partId: string) => `msg_${partId}`,
  revision: () => 0,
  answers: { answerOf: () => null, send: async () => undefined },
};

mount(() => (
  <View class="flex-1 bg-background">
    <Text testID="grants">{String(requests().filter((path) => path.endsWith("/markdown-image-grants")).length)}</Text>
    <View testID="settle" onPress={() => settled.set(true)}><Text>Settle</Text></View>
    <Text testID={`asked-${asked().at(-1)}`}>{asked().join(" ")}</Text>
    <View testID="recycle" onPress={() => recycled.set("part-next")}><Text>Recycle</Text></View>
    <View testID="film" onPress={() => recycled.set("part-video")}><Text>Film</Text></View>
    <View testID="row" style={{ width: 720 }}>
      <ChatPartText partId={recycled()} variant="assistant" uiBlocks={{ blocks, settled }} />
    </View>
    <View style={{ width: 720 }}>
      <ChatPartText partId="part-pictures" variant="assistant" uiBlocks={{ blocks, settled }} />
    </View>
  </View>
));
