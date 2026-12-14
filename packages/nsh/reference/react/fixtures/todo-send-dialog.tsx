import { useState } from "react";

import { TodoSendDialog } from "@/components/session/TodoSendDialog";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { useConfigStore } from "@/stores/useConfigStore";

import { TODO_SEND_DIALOG_STATE_PARAM, todoSendDialogStates } from "../../../src/ui/todo-send-dialog.states";
import type { TodoSendDialogConfig } from "../../../src/ui/todo-send-dialog.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const state = todoSendDialogStates.find((candidate) => candidate.id === new URLSearchParams(window.location.search).get(TODO_SEND_DIALOG_STATE_PARAM))
  ?? todoSendDialogStates[0];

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

installConfig(state?.config);

function tagParts(root: HTMLElement) {
  if (!state) return;
  const popup = root.querySelector('[data-slot="dialog-content"]');
  if (!popup) return;
  popup.setAttribute("data-testid", state.id);
  const buttons = [...popup.querySelectorAll("button")];
  const cancel = buttons.find((button) => button.textContent === "Cancel");
  cancel?.setAttribute("data-testid", `${state.id}-cancel`);
  cancel?.nextElementSibling?.setAttribute("data-testid", `${state.id}-send`);
  const goal = popup.querySelector('[role="checkbox"]');
  goal?.setAttribute("data-testid", `${state.id}-goal`);
  goal?.nextElementSibling?.setAttribute("data-testid", `${state.id}-goal-label`);
  popup.querySelector('[data-slot="skeleton"]')?.setAttribute("data-testid", `${state.id}-model-loading`);
}

export function TodoSendDialogFixture() {
  const [open, setOpen] = useState(true);
  if (!state) return null;
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <Tagger apply={tagParts} />
        <div dir={state.direction} style={{ width: 1280, height: 800 }}>
          <TodoSendDialog open={open} onOpenChange={setOpen} projectDirectory={state.config?.directory ?? null} {...state.props} onConfirm={() => undefined} />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
