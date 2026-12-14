import { Storage, Text, View, mount } from "nsh";

import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { useAssistantForkActions } from "../../../../../../src/ported/components/chat/message/body/useAssistantForkActions";
import { useHook } from "../../../../../../src/state/hooks/use-hook";
import { Toaster } from "../../../../../../src/ui/sonner";

import { FORK_ACTIONS_KEY } from "./use-assistant-fork-actions-keys";

const log: string[] = [];
const record = (entry: string) => {
  log.push(entry);
  void Storage.setItem(FORK_ACTIONS_KEY, JSON.stringify(log));
};

const session = (id: string, metadata?: Session["metadata"]): Session => ({
  id,
  projectID: "project",
  directory: "/repo",
  title: id,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  metadata,
});

useGlobalSessionsStore.setState({ activeSessions: [session("ses_plain")] });
useUIStore.setState({ setRunOverviewKey: (key) => record(`overview:${key}`) });
useSessionUIStore.setState({
  getDirectoryForSession: (id) => id === "ses_plain" ? "/repo/plain" : null,
  forkAfterMessage: async (id, messageId) => record(`fork-after:${id}:${messageId}`),
  createSessionFromAssistantMessage: async (source, execution) => {
    record(`create:${source.sessionId}:${source.directory}:${source.text}:${execution.agent}`);
    if (execution.createWorktree) {
      const error = new Error("Worktree creation requires a Git repository");
      error.name = "WorktreeRequiresGitRepositoryError";
      throw error;
    }
  },
});

const execution = (createWorktree: boolean) => ({
  providerID: "provider", modelID: "model", variant: "", agent: "build", instructions: "", createWorktree,
});

function Action(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress} class="h-6">
      <Text>{props.id}</Text>
    </View>
  );
}

function Host(props: { id: string; sessionId: string | undefined; text: string; effectiveDirectory: string | null; saved?: boolean }) {
  const actions = useHook(() => useAssistantForkActions({
    sessionId: props.sessionId,
    messageId: `${props.id}-message`,
    effectiveDirectory: props.effectiveDirectory,
    assistantPlanText: props.text,
    onSaved: props.saved ? () => record(`${props.id}:saved`) : undefined,
    openParallelComposer: (prompt) => record(`${props.id}:parallel:${prompt}`),
  }));
  const state = () => `${actions().isForkDialogOpen ? "open" : "closed"}|${actions().isForkSubmitting ? "submitting" : "idle"}|${actions().askOtherModelsSession?.id ?? "none"}`;
  return (
    <View>
      <Text testID={`${props.id}-state`} accessibilityLabel={state()}>{state()}</Text>
      <Action id={`${props.id}-click`} onPress={() => actions().handleForkClick({
        stopPropagation: () => record(`${props.id}:stop`),
        preventDefault: () => record(`${props.id}:prevent`),
      })} />
      <Action id={`${props.id}-confirm`} onPress={() => void actions().handleConfirmFork(execution(false))} />
      <Action id={`${props.id}-confirm-worktree`} onPress={() => void actions().handleConfirmFork(execution(true))} />
      <Action id={`${props.id}-from-here`} onPress={() => actions().handleForkFromHere()} />
      <Action id={`${props.id}-multirun`} onPress={() => actions().handleForkMultiRun()} />
      <Action id={`${props.id}-ask`} onPress={() => actions().handleAskOtherModels()} />
    </View>
  );
}

mount(() => (
  <View>
    <Host id="plan" sessionId="ses_plain" text="Plan text" effectiveDirectory={null} />
    <Host id="saved" sessionId="ses_plain" text="Saved plan" effectiveDirectory="/repo/effective" saved />
    <Host id="blank" sessionId="ses_plain" text="   " effectiveDirectory={null} />
    <Host id="orphan" sessionId="ses_unknown" text="Orphan plan" effectiveDirectory={null} />
    <Host id="none" sessionId={undefined} text="No session" effectiveDirectory={null} />
    <Toaster />
  </View>
));
