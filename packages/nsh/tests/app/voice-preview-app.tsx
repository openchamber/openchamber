import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { voicePreview } from "../../src/app/settings-pages/voice-preview";

const players = signal(0);
const sounding = signal(false);
const aborted = signal(false);
const answered = signal(false);
const answer = signal<((response: Response) => void) | null>(null);

Object.assign(globalThis, {
  Audio: class {
    src: string;
    constructor(src: string) { this.src = src; players.update((count) => count + 1); }
    pause() { sounding.set(false); }
    async play() { sounding.set(true); }
    load() {}
    removeAttribute() {}
  },
  fetch: (request: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((resolve) => {
    const url = request instanceof Request ? request.url : String(request);
    if (!/speak|speech/.test(url)) {
      resolve(new Response(null, { status: 503 }));
      return;
    }
    init?.signal?.addEventListener("abort", () => aborted.set(true));
    answer.set(resolve);
  }),
});

async function finish(response: Response) {
  answer()?.(response);
  for (let step = 0; step < 50; step += 1) await Promise.resolve();
  answered.set(true);
}

function App() {
  const preview = voicePreview();
  return (
    <View class="h-[300px] w-[390px]">
      <Text testID="play" onPress={() => preview.play({ provider: "say", text: "Hello", voice: "Alex", rate: 200, language: "" })}>play</Text>
      <Text testID="play-opencode" onPress={() => preview.play({ provider: "opencode", text: "Hello", model: "atlas/tts", playbackRate: 1 })}>play opencode</Text>
      <Text testID="stop" onPress={() => preview.stop()}>stop</Text>
      <Text testID="answer" onPress={() => void finish(new Response("sound"))}>answer</Text>
      <Text testID="refuse" onPress={() => void finish(Response.json({ error: "No credit left" }, { status: 500 }))}>refuse</Text>
      <Text testID="clear" onPress={() => preview.clearOpenCodeError()}>clear</Text>
      <Text>{`playing ${preview.playing?.provider ?? "nothing"}`}</Text>
      <Text>{`error ${preview.openCodeError ?? "none"}`}</Text>
      <Text>{answered() ? "answered" : answer() ? "asked" : "idle"}</Text>
      <Text>{`aborted ${aborted()}`}</Text>
      <Text>{`players ${players()}`}</Text>
      <Text>{sounding() ? "sounding" : "silent"}</Text>
    </View>
  );
}

mount(App);
