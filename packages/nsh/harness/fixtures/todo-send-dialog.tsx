import { host, signal, View } from "nsh";

import { TodoSendDialog } from "../../src/ui/todo-send-dialog";
import { useConfigStore } from "@/stores/useConfigStore";

import { TODO_SEND_DIALOG_STATE_PARAM, todoSendDialogStates } from "../../src/ui/todo-send-dialog.states";
import type { TodoSendDialogConfig } from "../../src/ui/todo-send-dialog.states";
import { probe } from "../probe";


const installConfig = (config: TodoSendDialogConfig | undefined) => {
  if (!config) return;
  const defaults = config.defaults;
  useConfigStore.setState({
    providers: config.providers,
    agents: [],
    activeDirectoryKey: config.directory,
    loadProviders: async () => undefined,
    loadAgents: async () => true,
    getDefaultVariantForModel: () => undefined,
    resolveDirectoryDefaultSelection: () => (defaults === "pending" ? new Promise(() => undefined) : Promise.resolve(defaults)),
  });
};

export function TodoSendDialogFixture() {
  const state = todoSendDialogStates.find((candidate) => candidate.id === host.params[TODO_SEND_DIALOG_STATE_PARAM]) ?? todoSendDialogStates[0];
  const open = signal(true);
  if (!state) return null;
  installConfig(state.config);
  return (
    <View testID="fixture" class="self-stretch w-[1280px] h-[800px] bg-background text-foreground antialiased" style={{ direction: state.direction }}>
      <TodoSendDialog
        testID={state.id}
        open={open()}
        onOpenChange={(next) => {
          probe(`open-change:${String(next)}`)();
          open.set(next);
        }}
        projectDirectory={state.config?.directory ?? null}
        {...state.props}
        onConfirm={(execution) => probe(`confirm:${execution.providerID}/${execution.modelID}:${execution.variant}:${execution.agent}`)()}
      />
    </View>
  );
}
