import "../../src/host/install";

import { batch, mount, signal, Text, View } from "nsh";

import type { AssistantMessage, Session, UserMessage } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { createWorkStatusSections } from "../../src/app/chat/work-status-sections";
import type { SessionRecord, WorkStatusSources } from "../../src/app/chat/work-status-sections";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { bridgeSync } from "../../src/state/sync-bridge";
import { Button } from "../../src/ui/button";

const turn = (sessionID: string, at: number): SessionRecord[] => {
  const user: UserMessage = { id: `${sessionID}-u${at}`, sessionID, role: "user", time: { created: at } };
  const answer: AssistantMessage = {
    id: `${sessionID}-a${at}`, sessionID, role: "assistant", agent: "build", providerID: "test", modelID: "test",
    time: { created: at + 100, completed: at + 5000 }, cost: 0, tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } },
  };
  return [{ info: user, parts: [] }, { info: answer, parts: [] }];
};

const ended = (at: number) => {
  const session: Session = {
    id: "ended", projectID: "p", directory: "/p", title: "Ended", cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 0, updated: at, idle: at },
  };
  useGlobalSessionsStore.getState().applySnapshot([session], []);
};

const loads: (() => void)[] = [];
let broken = true;
const sources: WorkStatusSources = {
  messages: async (id) => {
    if (id === "late") await new Promise<void>((resolve) => loads.push(resolve));
    if (id === "broken" && broken) throw new Error("broken");
    return [...turn(id, 1000), ...turn(id, 9000)];
  },
  session: async () => ({ cost: 0 }),
  knowledge: async () => ({ notes: [], plans: [], memory: { global: 0, project: 0 } }),
  git: () => undefined,
};

bridgeI18n();
bridgeRuntimeAPIs();
bridgeSync({ directory: () => "/p", sessions: () => ({ entries: [] }), live: () => ({ loaded: true, items: [] }), load: async () => {} });

ended(6000);

mount(() => {
  const sessionId = signal<string | null>("left");
  const working = signal(false);
  const historyLoaded = signal(false);
  const sections = createWorkStatusSections({ sessionId, directory: () => "/p", visible: () => false, working, historyLoaded }, sources);
  const show = (id: string, works = true) => batch(() => {
    sessionId.set(id);
    working.set(works);
  });
  return (
    <View class="flex-col bg-background">
      <Button testID="open-running" label="Open the running chat" onPress={() => show("running")} />
      <Button testID="go-back" label="Go back" onPress={() => show("left")} />
      <Button testID="open-late" label="Open an idle chat" onPress={() => show("late", false)} />
      <Button testID="open-ended" label="Open one the server knows" onPress={() => show("ended", false)} />
      <Button testID="open-broken" label="Open one that fails" onPress={() => show("broken", false)} />
      <Button testID="history-loaded" label="Load its history again" onPress={() => {
        broken = false;
        historyLoaded.set(true);
      }} />
      <Button testID="turn-ended" label="End the turn" onPress={() => ended(14_000)} />
      <Button testID="start-turn" label="Start a turn" onPress={() => working.set(true)} />
      <Button testID="load" label="Load" onPress={() => loads.splice(0).forEach((load) => load())} />
      <Text testID="figures">{sections().telemetry?.stats?.lastAssistantMessageId ?? "no figures"}</Text>
    </View>
  );
});
