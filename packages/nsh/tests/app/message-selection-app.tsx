import "../../src/host/install";

import { host, mount, Text, View } from "nsh";
import type { PressEvent } from "nsh";
import type { MessageShell, PartShell } from "openchamber-native";

import { probe } from "../../harness/probe";
import { createMessageSelection } from "../../src/app/chat/message-selection";
import { createTranscriptStore } from "../../src/stores/transcript";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { Button } from "../../src/ui/button";
import { MessageSelectionBar } from "../../src/ui/message-selection-bar";
import { answerRecord, promptRecord } from "./message-records";

const missing = host.params.case === "missing";
const text = (messageId: string): PartShell => ({
  id: `${messageId}:text`, messageId, kind: "text", tool: null, status: null, target: null, additions: 0, deletions: 0,
  hasDiff: false, chars: 4, preview: "text", live: false, started: null, ended: null,
});
const messages: MessageShell[] = [1, 2, 3].flatMap((turn): MessageShell[] => [
  { id: `u${turn}`, role: "user", created: turn * 100, parts: [text(`u${turn}`)] },
  { id: `a${turn}`, role: "assistant", created: turn * 100 + 1, completed: turn * 100 + 2, finish: "stop", parts: [text(`a${turn}`)] },
]);
const newest = [promptRecord("ses", "u3", "Three"), answerRecord("ses", "a3", "u3", "See [docs][d]\n\n[d]: https://example.com")];
const older = [
  promptRecord("ses", "u1", "One"), answerRecord("ses", "a1", "u1", "```js\nopen"),
  ...(missing ? [] : [promptRecord("ses", "u2", "Two")]), answerRecord("ses", "a2", missing ? "u1" : "u2", "Second"),
];

const transcript = createTranscriptStore({
  open: () => ({ id: "ses", title: "Session", directory: "/work/app", messages: messages.length, parts: messages.length }),
  messages: () => messages,
  subscribe: () => () => undefined,
  send: () => Promise.resolve(),
});
const press = (shift: boolean): PressEvent => ({
  position: { x: 0, y: 0 }, pagePosition: { x: 0, y: 0 }, clickCount: 1,
  modifiers: { shift, control: false, alt: false, platform: false, altGraph: false },
});

function MessageSelectionApp() {
  transcript.open();
  const selection = createMessageSelection({
    transcript,
    sessionId: () => "ses",
    directory: () => "/work/app",
    image: {
      target: () => "both",
      share: async (units) => {
        probe(`image:${units[0].messageId}:${units.length}`)();
        if (host.params.case === "image-failed") return { key: "chat.messageBody.toast.generateImageFailed", tone: "error" };
        return { key: "chat.messageBody.toast.imageSavedAndCopied", tone: "success" };
      },
    },
    readRecords: async (_target, enough) => {
      probe("read:newest")();
      if (enough(newest)) return newest;
      probe("read:older")();
      if (host.params.case === "changed") selection.selectionOf({ kind: "answer", turnId: "u3" })?.toggle();
      return [...older, ...newest];
    },
  });
  return (
    <View class="flex-1 gap-2 bg-background p-2">
      <Button testID="begin-first" label="First" onPress={() => selection.begin({ kind: "prompt", messageId: "u1" })} />
      <Button testID="begin-last" label="Last" onPress={() => selection.begin({ kind: "answer", turnId: "u3" })} />
      <Button testID="range" label="Range" onPress={() => selection.selectionOf({ kind: "answer", turnId: "u3" })?.toggle(press(true))} />
      <Text>{selection.active() ? "selecting" : "not selecting"}</Text>
      <MessageSelectionBar testID="bar" sessionId="ses" directory="/work/app" isMobile={false} radius="12px"
        selectedCount={selection.bar.selectedCount} imageTarget={selection.bar.imageTarget} onEnd={selection.bar.onEnd} exportSelection={selection.bar.exportSelection} />
    </View>
  );
}

bridgeI18n();
mount(MessageSelectionApp);
