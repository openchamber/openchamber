import type { Session } from "@/lib/opencode/model";
import type { ProviderWithModelList } from "@/stores/config/types";

export const ASK_UNIT = "ask-other-models-dialog";
export const FIRST_TURN_ID = "msg_ask_first";
export const RUN_KEY = "run-ask-example";
export const MODEL_NAME = "A model with a long display name for worktree comparisons";
export const MODEL_ID = "comparison";

export const askSession: Session = {
  id: "ses_ask_example",
  projectID: "ask-example",
  directory: "/projects/ask-example",
  title: "Compare a first answer",
  model: { providerID: "openai", id: "original" },
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
};

export const askProviders: ProviderWithModelList[] = [{
  id: "openai",
  name: "OpenAI",
  activation: "enabled",
  package: "openai",
  models: [{
    id: MODEL_ID,
    modelID: MODEL_ID,
    providerID: "openai",
    name: MODEL_NAME,
    capabilities: { tools: true, input: ["text"], output: ["text"] },
    variants: [{ id: "high" }],
    time: { released: 0 },
    cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }],
    status: "active",
    enabled: true,
    limit: { context: 0, output: 0 },
  }],
}];

export function exampleModels(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    instanceId: `comparison-${i + 1}`,
    providerID: "openai",
    modelID: MODEL_ID,
    displayName: MODEL_NAME,
  }));
}

export type AskOtherModelsDialogState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  open: boolean;
  prompt: "first" | "checking" | "later" | "missing" | "unavailable";
  count: number;
  launch: "success" | "pending" | "error" | "later" | "partial";
  starting: boolean;
};

function state(suffix: string, overrides: Partial<AskOtherModelsDialogState> = {}): AskOtherModelsDialogState {
  return {
    id: suffix ? `${ASK_UNIT}-${suffix}` : ASK_UNIT,
    width: 1280,
    direction: "ltr",
    locale: "en",
    open: true,
    prompt: "first",
    count: 0,
    launch: "success",
    starting: false,
    ...overrides,
  };
}

export const askOtherModelsDialogStates = [
  state(""),
  state("closed", { open: false }),
  state("checking", { prompt: "checking" }),
  state("later-turn", { prompt: "later" }),
  state("no-prompt", { prompt: "missing" }),
  state("unavailable", { prompt: "unavailable" }),
  state("one", { count: 1 }),
  state("several", { count: 2 }),
  state("starting", { count: 1, launch: "pending", starting: true }),
  state("ready-to-start", { count: 1, launch: "pending" }),
  state("launch-error", { count: 1, launch: "error" }),
  state("launch-later", { count: 1, launch: "later" }),
  state("launch-partial", { count: 2, launch: "partial" }),
  state("narrow", { width: 390, count: 2 }),
  state("rtl", { direction: "rtl", locale: "ar", count: 1 }),
] as const;

export function askState(id: string) {
  return askOtherModelsDialogStates.find((entry) => entry.id === id) ?? askOtherModelsDialogStates[0];
}
