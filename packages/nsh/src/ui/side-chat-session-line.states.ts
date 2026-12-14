import type { Session } from "@/lib/opencode/model";
import type { ProviderWithModelList } from "@/stores/config/types";

const model = (id: string, name: string, variants: readonly string[]): ProviderWithModelList["models"][number] => ({
  id,
  modelID: id,
  providerID: "anthropic",
  name,
  capabilities: { tools: true, input: ["text"], output: ["text"] },
  variants: variants.map((variant) => ({ id: variant })),
  time: { released: 0 },
  cost: [],
  status: "active",
  enabled: true,
  limit: { context: 200_000, output: 32_000 },
});

export const sideChatSessionLineProviders: ProviderWithModelList[] = [{
  id: "anthropic",
  name: "Anthropic",
  activation: "enabled",
  package: "",
  models: [model("claude-sonnet-4-5", "Claude Sonnet 4.5", ["high", "max"]), model("claude-haiku-4-5", "Claude Haiku 4.5", [])],
}];

export type SideChatSessionLineState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  session: Session;
  projectLabel: string;
};

const session = (id: string, directory: string, agent: string | undefined, modelId: string | undefined, variant?: string): Session => {
  const ref: NonNullable<Session["model"]> | undefined = modelId ? { providerID: "anthropic", id: modelId } : undefined;
  if (ref && variant) ref.variant = variant;
  return {
    id,
    projectID: "project",
    directory,
    title: id,
    agent,
    model: ref,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  };
};

export const sideChatSessionLineStates: readonly SideChatSessionLineState[] = [
  {
    id: "side-chat-session-line-agent-model", width: 420, direction: "ltr",
    session: session("ses_side_1", "/work/openchamber", "build", "claude-sonnet-4-5"), projectLabel: "/work/openchamber",
  },
  {
    id: "side-chat-session-line-model-only", width: 420, direction: "ltr",
    session: session("ses_side_2", "/work/site", undefined, "gpt-5"), projectLabel: "/work/site",
  },
  {
    id: "side-chat-session-line-project-only", width: 420, direction: "ltr",
    session: session("ses_side_3", "/Users/me/projects/clients/acme/web", undefined, undefined), projectLabel: ".../clients/acme/web",
  },
  {
    id: "side-chat-session-line-effort", width: 420, direction: "ltr",
    session: session("ses_side_6", "/work/openchamber", "build", "claude-sonnet-4-5", "High"), projectLabel: "/work/openchamber",
  },
  {
    id: "side-chat-session-line-no-levels", width: 420, direction: "ltr",
    session: session("ses_side_7", "/work/openchamber", "build", "claude-haiku-4-5", "high"), projectLabel: "/work/openchamber",
  },
  {
    id: "side-chat-session-line-narrow", width: 180, direction: "ltr",
    session: session("ses_side_4", "/work/openchamber", "plan", "claude-sonnet-4-5"), projectLabel: "/work/openchamber",
  },
  {
    id: "side-chat-session-line-rtl", width: 420, direction: "rtl",
    session: session("ses_side_5", "/work/openchamber", "build", "claude-sonnet-4-5"), projectLabel: "/work/openchamber",
  },
];
