import { computed, mount, signal, Storage, Text, View } from "nsh";
import type { MessageShell } from "openchamber-native";

import type { ChatData, OpenedSession } from "../../src/app/chat/chat-data";
import { keepSavedHistory } from "../../src/app/chat/saved-history";
import { createTranscriptStore } from "../../src/stores/transcript";

const saved: MessageShell = {
  id: "m1", role: "user", created: 1,
  parts: [{ id: "m1:text:0", messageId: "m1", kind: "text", additions: 0, deletions: 0, hasDiff: false, size: 0, live: false }],
};
const session = { id: "s1", title: "t", directory: "/p", messages: 1, parts: 1 };
let events = "";
const note = (event: string) => {
  events += `${event};`;
  void Storage.setItem("events", events);
};

function App() {
  const opened = signal<OpenedSession>({ session: "s1", loaded: true, cacheOnly: true });
  const findingPlace = signal(true);
  const source = { open: () => session, messages: () => [saved], subscribe: () => () => {}, send: async () => {} };
  const transcript = createTranscriptStore(source);
  const data: ChatData = {
    opened, connectionError: () => null, sessions: () => [], openSession: () => {}, readAgain: async () => {}, abort: async () => {}, source,
    persisted: { seed: async () => { note("seed"); return true; }, shown: (id) => note(`shown ${id}`), save: async () => note("save"), forget: () => {} },
  };
  transcript.open();
  keepSavedHistory({ data, transcript, opened: () => opened().session, loaded: computed(() => opened().loaded), sessionId: () => "s1", directory: () => "/p", findingPlace, needsHistory: () => false, onSavedCopy: () => {} });
  return (
    <View>
      <Text testID="place" onPress={() => { note("place"); findingPlace.set(false); }}>place</Text>
      <Text testID="server" onPress={() => { note("server"); opened.set({ session: "s1", loaded: true, cacheOnly: false }); }}>server</Text>
    </View>
  );
}

mount(App);
