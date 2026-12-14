import type { Agent, Model } from "@/lib/opencode/model";
import type { ConfigStore, ProviderWithModelList } from "@/stores/config/types";

const UNIT = "review-flow-dialog";
export const REVIEW_FLOW_FRAME = { width: 1280, height: 800 };
export const REVIEW_FLOW_SPACE = "0123456789ab";
const LOCAL_DIRECTORY = "/workspace/openchamber";
const SPACE_DIRECTORY = `/spaces/${REVIEW_FLOW_SPACE}`;
const REMOTE_DIRECTORY = "/nodes/0123456789ab/workspace/openchamber";

function model(providerID: string, id: string, name: string, variants: string[] = []): Model {
  return {
    providerID, id, modelID: id, name, variants: variants.map((id) => ({ id })),
    capabilities: { tools: true, input: ["text"], output: ["text"] },
    time: { released: 0 }, cost: [], status: "active", enabled: true, limit: { context: 100_000, output: 4_096 },
  };
}

const go = "opencode-go";
const anthropic = "anthropic";
const flash = model(go, "flash", "Flash Review", ["low", "high"]);
const quick = model(go, "quick", "Quick Review");
const spaceModel = model(anthropic, "space-review", "Space Review");
const long = model(go, "long", "A very long review model name that keeps going past the width of the picker", ["high"]);
const goProvider: ProviderWithModelList = { id: go, name: "OpenCode Go", activation: "enabled", package: "", models: [flash, quick, long] };
const spaceProvider: ProviderWithModelList = { id: anthropic, name: "Anthropic", activation: "enabled", package: "", models: [spaceModel] };

const agents: Agent[] = [
  { id: "build", name: "build", displayName: "build", mode: "primary", hidden: false, permissions: [], request: { settings: {}, headers: {}, body: {} } },
  { id: "plan", name: "plan", displayName: "plan", mode: "all", hidden: false, permissions: [], request: { settings: {}, headers: {}, body: {} } },
  { id: "worker", name: "worker", displayName: "Worker", mode: "subagent", hidden: false, permissions: [], request: { settings: {}, headers: {}, body: {} } },
];

const current = { currentProviderId: go, currentModelId: flash.id, currentVariant: "high", currentAgentName: "build" };
const noSelection = { currentProviderId: "", currentModelId: "", currentAgentName: "" };
type Seed = Pick<ConfigStore, "currentProviderId" | "currentModelId" | "currentAgentName" | "currentVariant" | "providers" | "agents" | "providersLoaded" | "agentsLoaded" | "lastDisconnectReason">;

type StateOptions = {
  open?: boolean;
  submitting?: boolean;
  autoReviewAvailable?: boolean;
  projectDirectory?: string | null;
  catalogDirectory?: string;
  held?: readonly string[];
  fallbackModel?: { providerId: string; modelId: string };
  width?: number;
  locale?: "en" | "ar";
  seed?: Partial<Seed>;
};

const pending = { ...noSelection, providers: [], agents: [], providersLoaded: false, agentsLoaded: false };

export const reviewFlowDialogStates = {
  base: {},
  closed: { open: false },
  submitting: { submitting: true },
  "no-auto-review": { autoReviewAvailable: false },
  "no-variants": { seed: { currentModelId: quick.id } },
  empty: { projectDirectory: null, seed: { ...noSelection, providers: [], agents: [] } },
  loading: { seed: pending },
  unavailable: { seed: { ...pending, lastDisconnectReason: "init_error" } },
  fallback: { seed: { currentProviderId: "", currentModelId: "" } },
  "empty-provider": { seed: { currentModelId: "", providers: [{ ...goProvider, models: [] }] } },
  "space-allowed": { projectDirectory: SPACE_DIRECTORY, held: [go] },
  "space-fallback": {
    projectDirectory: SPACE_DIRECTORY,
    held: [anthropic],
    fallbackModel: { providerId: anthropic, modelId: spaceModel.id },
  },
  "space-empty": { projectDirectory: SPACE_DIRECTORY, held: [] },
  "remote-catalog": { projectDirectory: REMOTE_DIRECTORY, catalogDirectory: REMOTE_DIRECTORY, seed: { currentVariant: "remote" } },
  narrow: { width: 390, seed: { currentModelId: long.id } },
  rtl: { locale: "ar" },
} satisfies Record<string, StateOptions>;

export const reviewFlowDialogVariants = Object.keys(reviewFlowDialogStates)
  .filter((state) => state !== "base")
  .map((state) => `${UNIT}-${state}`);

export function reviewFlowFixtureState(requested: string) {
  const name = requested.replace(/^review-flow-dialog-/, "");
  const entry = Object.entries(reviewFlowDialogStates).find(([key]) => key === name);
  const options: StateOptions = entry?.[1] ?? {};
  const projectDirectory = options.projectDirectory === undefined ? LOCAL_DIRECTORY : options.projectDirectory;
  const seed: Seed = {
    ...current, providers: [goProvider, spaceProvider], agents,
    providersLoaded: true, agentsLoaded: true, lastDisconnectReason: null, ...options.seed,
  };
  const directoryScoped: ConfigStore["directoryScoped"] = options.catalogDirectory ? {
    [options.catalogDirectory]: {
      ...seed,
      providers: [{ ...goProvider, models: [model(go, flash.id, "Remote Flash Review", ["remote"])] }],
      selectedProviderId: go, agentModelSelections: {}, defaultProviders: {},
    },
  } : {};
  return {
    ...options, projectDirectory,
    id: `${UNIT}-${entry?.[0] ?? "base"}`,
    config: { ...seed, directoryScoped, activeDirectoryKey: "__global__" },
  };
}
