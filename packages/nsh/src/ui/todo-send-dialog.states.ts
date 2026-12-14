import type { ConfigStore, ProviderWithModelList } from "@/stores/config/types";

export type TodoSendDirectoryDefaults = NonNullable<Awaited<ReturnType<ConfigStore["resolveDirectoryDefaultSelection"]>>>;

export type TodoSendDialogConfig = {
  directory: string;
  providers: ProviderWithModelList[];
  defaults: TodoSendDirectoryDefaults | null | "pending";
};

const model = (providerID: string, id: string, variants: readonly string[] = []): ProviderWithModelList["models"][number] => ({
  id,
  modelID: id,
  providerID,
  name: id,
  capabilities: { tools: true, input: ["text"], output: ["text"] },
  variants: variants.map((variant) => ({ id: variant })),
  time: { released: 0 },
  cost: [],
  status: "active",
  enabled: true,
  limit: { context: 200_000, output: 32_000 },
});

const provider = (id: string, models: ProviderWithModelList["models"]): ProviderWithModelList => ({
  id,
  name: id,
  activation: "enabled",
  package: "",
  models,
});

const PROVIDERS: ProviderWithModelList[] = [
  provider("fallback", [model("fallback", "first-model")]),
  provider("anthropic", [model("anthropic", "claude", ["high", "max"])]),
];

export type TodoSendDialogState = {
  id: string;
  direction: "ltr" | "rtl";
  config?: TodoSendDialogConfig;
  props: {
    target: "session" | "worktree";
    submitting: boolean;
    allowRunAsGoal: boolean;
  };
};

export const TODO_SEND_DIALOG_STATE_PARAM = "state";

export const todoSendDialogStates: readonly TodoSendDialogState[] = [
  { id: "todo-send-dialog-session", direction: "ltr", props: { target: "session", submitting: false, allowRunAsGoal: false } },
  { id: "todo-send-dialog-worktree-goal", direction: "ltr", props: { target: "worktree", submitting: false, allowRunAsGoal: true } },
  { id: "todo-send-dialog-submitting", direction: "ltr", props: { target: "session", submitting: true, allowRunAsGoal: true } },
  {
    id: "todo-send-dialog-defaults",
    direction: "ltr",
    props: { target: "worktree", submitting: false, allowRunAsGoal: false },
    config: { directory: "/repo-b", providers: PROVIDERS, defaults: { providerId: "anthropic", modelId: "claude", variant: "high", agentName: "plan" } },
  },
  {
    id: "todo-send-dialog-defaults-pending",
    direction: "ltr",
    props: { target: "worktree", submitting: false, allowRunAsGoal: false },
    config: { directory: "/repo-pending", providers: PROVIDERS, defaults: "pending" },
  },
  {
    id: "todo-send-dialog-first-model",
    direction: "ltr",
    props: { target: "session", submitting: false, allowRunAsGoal: false },
    config: { directory: "/repo-none", providers: PROVIDERS, defaults: null },
  },
  { id: "todo-send-dialog-rtl", direction: "rtl", props: { target: "worktree", submitting: false, allowRunAsGoal: true } },
];
