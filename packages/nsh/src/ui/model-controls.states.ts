import type { BtwSelection } from "@/stores/useBtwStore";

export const MODEL_CONTROLS_FRAME = { width: 720, height: 560 };

const OPENAI_MODELS = [
  { id: "gpt-5.5", name: "GPT-5.5", providerID: "openai", variants: { low: {}, medium: {}, high: {} } },
  { id: "gpt-5.5-mini", name: "GPT-5.5 mini", providerID: "openai", variants: {} },
];
const ANTHROPIC_MODELS = [
  { id: "claude-opus-5-5", name: "Claude Opus 5.5 with a deliberately long display name for truncation", providerID: "anthropic", variants: { max: {} } },
];

const agent = (name: string, displayName: string, description?: string) => ({
  id: name,
  name,
  displayName,
  description,
  mode: "primary" as const,
  hidden: false,
  request: { settings: {}, headers: {}, body: {} },
  permissions: [],
});

export const modelControlsSeed = {
  providers: [
    { id: "openai", name: "OpenAI", models: OPENAI_MODELS },
    { id: "anthropic", name: "Anthropic", models: ANTHROPIC_MODELS },
  ],
  agents: [
    agent("build", "Build", "Writes and edits code in the workspace."),
    agent("plan", "Plan", "Reads the code and proposes a plan without editing."),
    agent("review", "Перевірка коду"),
  ],
  currentProviderId: "openai",
  currentModelId: "gpt-5.5",
  currentVariant: "high",
  currentVariantSelection: { override: "high", inherited: undefined },
  currentAgentName: "build",
  providersLoaded: true,
  agentsLoaded: true,
  settingsDefaultsLoaded: true,
};

export type ModelControlsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    selection?: BtwSelection;
    sessionId?: string | null;
    agentOnly?: boolean;
  };
  columnDirectory?: string;
  modelMissing?: boolean;
  agentMissing?: boolean;
};

export const MODEL_CONTROLS_UNLOADED_DIRECTORY = "/workspace/not-loaded";

const PLAN_OPUS: BtwSelection = { agent: "plan", model: { providerId: "anthropic", modelId: "claude-opus-5-5" }, variant: "max" };
const BUILD_MINI: BtwSelection = { agent: "build", model: { providerId: "openai", modelId: "gpt-5.5-mini" }, variant: undefined };
const RETIRED: BtwSelection = { agent: "build", model: { providerId: "openai", modelId: "gpt-4-retired" }, variant: undefined };
const GHOST_AGENT: BtwSelection = { agent: "ghost-agent", model: { providerId: "openai", modelId: "gpt-5.5" }, variant: "medium" };
const AUTO: BtwSelection = { agent: "build", model: { providerId: "openchamber", modelId: "auto" }, variant: undefined };
const REVIEW_LOW: BtwSelection = { agent: "review", model: { providerId: "openai", modelId: "gpt-5.5" }, variant: "low" };

export const modelControlsStates: readonly ModelControlsState[] = [
  { id: "model-controls-store", width: 560, direction: "ltr", props: {} },
  { id: "model-controls-selection", width: 560, direction: "ltr", props: { selection: PLAN_OPUS, sessionId: "ses_plan" } },
  { id: "model-controls-no-variants", width: 560, direction: "ltr", props: { selection: BUILD_MINI, sessionId: "ses_mini" } },
  { id: "model-controls-agent-only", width: 560, direction: "ltr", props: { selection: REVIEW_LOW, sessionId: "ses_review", agentOnly: true } },
  { id: "model-controls-model-missing", width: 560, direction: "ltr", props: { selection: RETIRED, sessionId: "ses_retired" }, modelMissing: true },
  { id: "model-controls-agent-missing", width: 560, direction: "ltr", props: { selection: GHOST_AGENT, sessionId: "ses_ghost" }, agentMissing: true },
  { id: "model-controls-auto", width: 560, direction: "ltr", props: { selection: AUTO, sessionId: "ses_auto" } },
  {
    id: "model-controls-loading",
    width: 560,
    direction: "ltr",
    props: { selection: BUILD_MINI, sessionId: "ses_loading" },
    columnDirectory: MODEL_CONTROLS_UNLOADED_DIRECTORY,
  },
  { id: "model-controls-narrow", width: 280, direction: "ltr", props: { selection: PLAN_OPUS, sessionId: "ses_narrow" } },
  { id: "model-controls-no-model-label", width: 200, direction: "ltr", props: {} },
  { id: "model-controls-collapsed", width: 160, direction: "ltr", props: {} },
  { id: "model-controls-agent-icon-only", width: 100, direction: "ltr", props: {} },
  { id: "model-controls-rtl", width: 560, direction: "rtl", props: { selection: REVIEW_LOW, sessionId: "ses_rtl" } },
];
