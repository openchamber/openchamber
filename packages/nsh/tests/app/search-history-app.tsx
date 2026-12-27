import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";
import type { MessageShell, PartShell, TranscriptChange } from "openchamber-native";

import { probe } from "../../harness/probe";
import { createEntryPosition } from "../../src/app/chat/entry-position";
import type { ChatData } from "../../src/app/chat/chat-data";
import { keepSavedHistory } from "../../src/app/chat/saved-history";
import { createSearchScrollNode } from "../../src/app/chat/search-scroll-node";
import { Transcript, type TranscriptView } from "../../src/chat/Transcript";
import { createTranscriptStore } from "../../src/stores/transcript";
import { Button } from "../../src/ui/button";

const PAGES = 6;
const TURNS = 8;
const byHand = host.params.pages === "by hand";
const saved = host.params.pages === "saved copy";
let release: (() => void) | null = null;
const text = (messageId: string): PartShell => ({
  id: `${messageId}:text`, messageId, kind: "text", tool: null, status: null, target: null, additions: 0, deletions: 0,
  hasDiff: false, chars: 4, preview: "text", live: false, started: null, ended: null,
});
const pageOf = (page: number): MessageShell[] => Array.from({ length: TURNS }, (_, turn): MessageShell[] => {
  const at = (PAGES - page) * 10_000 + turn * 100;
  return [
    { id: `u${page}-${turn}`, role: "user", created: at, parts: [text(`u${page}-${turn}`)] },
    { id: `a${page}-${turn}`, role: "assistant", created: at + 1, completed: at + 2, finish: "stop", parts: [text(`a${page}-${turn}`)] },
  ];
}).flat();

let messages = pageOf(0);
let page = 0;
let deliver: ((changes: TranscriptChange[]) => void) | null = null;
const opened = signal({ session: "ses", loaded: true, hasOlder: true, cacheOnly: saved });
const outcome = signal("idle");

const source: ChatData["source"] = {
  open: () => ({ id: "ses", title: "Session", directory: "/work/app", messages: messages.length, parts: messages.length }),
  messages: () => messages,
  subscribe: (listener) => {
    deliver = listener;
    return () => undefined;
  },
  send: () => Promise.resolve(),
};
const data: ChatData = {
  opened,
  connectionError: () => null,
  sessions: () => [],
  openSession: () => undefined,
  abort: () => Promise.resolve(),
  source,
  persisted: saved ? {
    seed: () => Promise.resolve(true),
    save: () => Promise.resolve(),
    shown: () => {
      probe("fresh")();
      opened.set({ ...opened(), cacheOnly: false });
    },
  } : undefined,
  loadOlder: async () => {
    await new Promise<void>((resolve) => {
      if (byHand) release = resolve;
      else requestAnimationFrame(() => resolve());
    });
    page += 1;
    probe("older")();
    messages = [...pageOf(page), ...messages];
    deliver?.([{ kind: "replace", messages }]);
    opened.set({ ...opened(), hasOlder: page < PAGES });
  },
};

function SearchHistoryApp() {
  const transcript = createTranscriptStore(source);
  let view: TranscriptView | null = null;
  const placed: typeof transcript = {
    ...transcript,
    search: { ...transcript.search, place: (messageId) => ({ partId: `${messageId}:text`, order: 0 }) },
  };
  const entry = createEntryPosition({
    data, transcript, sessionId: () => "ses", directory: () => "/work/app", view: () => view,
    hasLayout: () => true, hasOlder: () => opened().hasOlder, loaded: () => true,
  });
  keepSavedHistory({
    data, transcript, opened: () => opened().session, loaded: () => opened().loaded, sessionId: () => "ses", directory: () => "/work/app",
    findingPlace: entry.findingPlace, needsHistory: entry.needsHistory, onSavedCopy: () => undefined,
  });
  const node = createSearchScrollNode({ transcript: placed, sessionId: () => "ses", view: () => view, loadUntilMessage: entry.loadUntilMessage });
  transcript.load();
  entry.enter("ses");
  const find = (messageId: string) => {
    outcome.set("looking");
    node.showSearchMatch({
      sessionId: "ses", target: { messageId, reasoning: false }, terms: ["text"], place: { kind: "index", index: 0 },
      takeViewport: entry.takeViewport,
      onShown: () => outcome.set("shown"),
      onNotFound: () => outcome.set("not found"),
      onInterrupted: () => outcome.set("interrupted"),
    });
  };
  return (
    <View class="flex-1 bg-background">
      <View class="flex-row gap-2">
        <Button testID="find-old" label="Old" onPress={() => find("u5-0")} />
        <Button testID="find-gone" label="Gone" onPress={() => find("gone")} />
        <Button testID="page" label="Page" onPress={() => release?.()} />
        <Button testID="reader" label="Reader" onPress={entry.takeViewport} />
        <Text testID="outcome">{outcome()}</Text>
      </View>
      <Transcript store={transcript} onUserScroll={entry.takeViewport} onView={(next) => { view = next; }} />
    </View>
  );
}

mount(SearchHistoryApp);
