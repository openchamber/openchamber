import { mount, signal, Text, View } from "nsh";

import type { SyncEvent } from "@/lib/opencode/events";
import type { Session } from "@/lib/opencode/model";

import "../../src/host/install";
import { observeSessionContext } from "../../src/app/context-panel/session-context";
import type { SessionContextPage } from "../../src/app/context-panel/session-context";
import { Button } from "../../src/ui/button";

const record = (id: string, title: string): Session => ({ id, title, directory: "/repo", projectID: "repo", version: "1", cost: 1, time: { created: 1, updated: 1 } });
const message = (id: string, sessionID: string): NonNullable<SessionContextPage["messages"]>[number] => ({ info: { id, sessionID, role: "synthetic", time: { created: 1 }, text: id }, parts: [] });

const reply = (sessionID: string): SyncEvent => ({ type: "message.updated", properties: { info: { id: "reply", sessionID, role: "assistant", time: { created: 5 }, agent: "build", providerID: "p", modelID: "m" } } });
const part = (sessionID: string, text: string): SyncEvent => ({ type: "message.part.updated", properties: { sessionID, part: { id: "text", sessionID, messageID: "reply", type: "text", text, time: { start: 5 } } } });
const streamed = (sessionID: string, delta: string): SyncEvent => ({ type: "message.part.delta", properties: { sessionID, messageID: "reply", partID: "text", field: "text", delta } });

const pages = new Set<SessionContextPage>();
const drawn = (page: SessionContextPage | null) => {
  if (page) pages.add(page);
  return pages.size;
};

function App() {
  const sessionId = signal("first");
  const reads = signal(0);
  let onServer = ["one"];
  let waiting = false;
  let failing = { session: false, messages: false };
  let send: ((events: SyncEvent[], settles: boolean) => void) | null = null;
  const page = observeSessionContext({ sessionId, directory: () => "/repo", visible: () => true, server: () => "server" }, {
    session: async (id) => {
      if (failing.session) throw new Error("session is down");
      return record(id, `Title of ${id}`);
    },
    messages: async (id) => {
      reads.update((count) => count + 1);
      if (failing.messages) throw new Error("messages are down");
      return [...onServer].reverse().map((name) => message(`${id}-${name}`, id));
    },
    inbox: async (id) => waiting ? [{ info: { id: `${id}-waiting`, sessionID: id, role: "user", time: { created: 9 }, pending: true }, parts: null }] : [],
    follow: (_id, take) => {
      send = take;
      return () => { send = null; };
    },
  });
  return (
    <View class="h-[400px] w-[500px] gap-1 bg-background">
      <Button label="Agent step" onPress={() => { onServer = [...onServer, "two"]; send?.([], true); }} />
      <Button label="Prompt waits" onPress={() => { waiting = true; send?.([], true); }} />
      <Button label="Delivered during a read" onPress={() => {
        send?.([], true);
        onServer = [...onServer, "two"];
        send?.([{ type: "message.patched", properties: { sessionID: "first", messageID: "first-two", patch: { time: { created: 2 } } } }], false);
      }} />
      <Button label="Reply starts" onPress={() => send?.([reply("first"), part("first", "")], false)} />
      <Button label="Reply streams" onPress={() => { for (const delta of ["Hel", "lo"]) send?.([streamed("first", delta)], false); }} />
      <Button label="Fail messages" onPress={() => { failing = { session: false, messages: true }; }} />
      <Button label="Fail session" onPress={() => { failing = { session: true, messages: false }; }} />
      <Button label="Recover" onPress={() => { failing = { session: false, messages: false }; }} />
      <Button label="Second session" onPress={() => sessionId.set("second")} />
      <Text>{`Shown: ${page()?.messages?.map(({ info }) => info.id).join(" ") ?? "nothing"}`}</Text>
      <Text>{`Text: ${page()?.messages?.flatMap(({ parts }) => parts).map((entry) => entry.type === "text" ? entry.text : "").join("") ?? ""}`}</Text>
      <Text>{`Drawn: ${drawn(page())}`}</Text>
      <Text>{`Session: ${page()?.session?.title ?? "unknown"}`}</Text>
      <Text>{`Reads: ${reads()}`}</Text>
    </View>
  );
}

mount(App);
