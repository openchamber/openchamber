import "../../src/host/install";
import { installScreenProviders } from "./screen-providers";

import { mount, signal, Text, View } from "nsh";

import type { AssistantMessage, Session, UserMessage } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionWarmingStore } from "@/stores/useSessionWarmingStore";

import { createWorkStatusSections } from "../../src/app/chat/work-status-sections";
import type { WorkStatusSources } from "../../src/app/chat/work-status-sections";
import { Button } from "../../src/ui/button";
import { WorkStatusSectionList } from "../../src/ui/work-status-section-list";

const DIRECTORY = "/p";
const usage = { input: 1000, output: 10, reasoning: 0, cache: { read: 0, write: 0 } };
const sources: WorkStatusSources = {
  messages: async (sessionID) => {
    const user: UserMessage = { id: `${sessionID}-u`, sessionID, role: "user", time: { created: 1000 } };
    const answer: AssistantMessage = {
      id: `${sessionID}-a`, sessionID, role: "assistant", agent: "build", providerID: "test", modelID: "test",
      time: { created: 1100, completed: 5000 }, cost: 0, tokens: usage,
    };
    return [{ info: user, parts: [] }, { info: answer, parts: [] }];
  },
  session: async () => ({ cost: 0 }),
  knowledge: async () => ({ notes: [], plans: [], memory: { global: 0, project: 0 } }),
  git: () => undefined,
};

installScreenProviders(DIRECTORY);
const session = (id: string, parentID?: string): Session => ({
  id, projectID: "p", directory: DIRECTORY, title: id, cost: 0, tokens: usage, time: { created: 0, updated: 5000 }, parentID,
});
useGlobalSessionsStore.getState().applySnapshot([session("warm"), session("cold"), session("child", "warm")], []);

const asked = signal<string[]>([]);
let revision = 1;
const answer = (sessions: { sessionId: string; warmUntil: number | null }[], enabled = true) =>
  useSessionWarmingStore.getState().applySnapshot({ revision: revision++, enabled, minutes: 60, sessions });
useSessionWarmingStore.setState({
  setSessionWarm: async (sessionId, directory, warm) => {
    asked.set([...asked(), `${sessionId} ${directory} ${warm}`]);
    answer(warm ? [{ sessionId, warmUntil: null }] : []);
  },
});

mount(() => {
  const sessionId = signal<string | null>("warm");
  const sections = createWorkStatusSections({ sessionId, directory: () => DIRECTORY, visible: () => true, working: () => false }, sources);
  return (
    <View class="w-[400px] flex-col bg-background">
      <Button testID="enable" label="Allow warming" onPress={() => answer([{ sessionId: "warm", warmUntil: Date.now() + 600_000 }])} />
      <Button testID="disable" label="Forbid warming" onPress={() => answer([], false)} />
      {["warm", "cold", "child"].map((id) => <Button testID={`open-${id}`} label={`Open ${id}`} onPress={() => sessionId.set(id)} />)}
      <Text testID="asked">{`asked: ${asked().join(", ")}`}</Text>
      <WorkStatusSectionList
        testID="status"
        sessionId={sessionId()}
        directory={DIRECTORY}
        repositoryEnabled={false}
        layout={{ sectionOrder: ["session"], hiddenSections: [] }}
        sections={sections()}
      />
    </View>
  );
});
