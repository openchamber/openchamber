import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { useConfigStore } from "@/stores/useConfigStore";
import { useSelectionStore } from "@/sync/selection-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { createComposerChoices, storePicks, type SessionRecordChoice } from "../../src/app/composer/composer-choices";
import { lacksModel } from "../../src/app/composer/send-failure";
import { select } from "../../src/state/bind";
import { catalogFor } from "./composer-context-catalog";

globalThis.fetch = () => new Promise<Response>(() => undefined);

const RECORD = { agent: "review", model: "openai-provider/openai-model", variant: null };

const { providers } = catalogFor("openai");

const listed = [...providers, ...catalogFor("other").providers];
let listAnswer = listed;
opencodeClient.getProvidersForConfig = async () => ({
  providers: listAnswer, models: listAnswer.flatMap(({ models }) => models.map((model) => ({ ...model, type: "chat" as const }))),
});

function App() {
  const chat = signal("ses_1");
  const records = signal<Record<string, SessionRecordChoice>>({});
  const reply = signal<SessionRecordChoice | null>(null);
  const pressed = signal("none");
  useConfigStore.setState({ settingsDefaultsLoaded: true, settingsDefaultModel: "anthropic/default" });
  useConfigStore.getState().applyDefaultModelAgentSelection();
  useSessionUIStore.setState({ currentSessionId: "ses_1" });
  const choices = createComposerChoices(() => "/repo/app", chat, () => records()[chat()] ?? null, reply, () => null);
  const shown = select(useConfigStore, (state) => `${storePicks(state).model}:${storePicks(state).agent}`);
  const saved = select(useSelectionStore, (state) => state.getSessionModelSelection("ses_1")?.modelId ?? "none");
  const lists = signal(0);
  const readList = (answer: typeof listed) => {
    listAnswer = answer;
    void useConfigStore.getState().loadProviders({ directory: "/repo/app", fresh: true }).then(() => lists.update((count) => count + 1));
  };
  const press = () => {
    if (lacksModel(storePicks().model)) return pressed.set("refused");
    const { model, agent } = choices.picks(chat());
    pressed.set(`carries ${model}:${agent}`);
  };
  const openSecond = () => {
    useSessionUIStore.setState({ currentSessionId: "ses_2" });
    chat.set("ses_2");
  };
  const button = (testID: string, onPress: () => void) => <View testID={testID} class="h-6 w-20" onPress={onPress} />;
  return (
    <View class="h-[400px] w-[390px]">
      {button("open-project", () => void useConfigStore.getState().activateDirectory("/repo/app"))}
      {button("save-stale", () => useSelectionStore.getState().saveSessionModelSelection("ses_1", "openai", "stale"))}
      {button("pick", () => choices.controls(chat).onSelectModel("openai-provider", "picked", { agentName: "plan", applyVariant: false }))}
      {button("read-record", () => records.set({ ses_1: RECORD }))}
      {button("read-empty-record", () => records.set({ ses_1: { agent: null, model: null, variant: null } }))}
      {button("read-reply", () => reply.set({ agent: "build", model: "openai/replied", variant: null }))}
      {button("default-comes-back", () => useConfigStore.getState().applyDefaultModelAgentSelection())}
      {button("pick-effort", () => choices.controls(chat).onSelectVariant("high"))}
      {button("follow-agent", () => useConfigStore.getState().setAgent("review", { keepModel: true }))}
      {button("pick-agent", () => choices.controls(chat).onSelectAgent("build"))}
      {button("agent-followed-before", () => useSelectionStore.getState().followSessionAgent("ses_1", "build"))}
      {button("models-load", () => useConfigStore.setState({ providers, providersLoaded: true }))}
      {button("default-is-listed", () => useConfigStore.setState({ settingsDefaultModel: "other-provider/other-model" }))}
      {button("list-with", () => readList(listed))}
      {button("list-without", () => readList(listed.filter(({ id }) => id !== "openai-provider")))}
      {button("pick-own", () => choices.controls(chat).onSelectModel("openai-provider", "openai-model", { agentName: "review", applyVariant: false }))}
      {button("agents-load", () => useConfigStore.setState({ agentsLoaded: true }))}
      {button("open-second", openSecond)}
      {button("return", press)}
      <Text>{`shown:${shown()}`}</Text>
      <Text>{`pressed:${pressed()}`}</Text>
      <Text>{`lists:${lists()}`}</Text>
      <Text>{`saved:${saved()}`}</Text>
    </View>
  );
}

mount(App);
