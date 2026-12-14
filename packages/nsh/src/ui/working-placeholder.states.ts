import type { AgentStatus } from "@/lib/agentStatus";

type WorkingPlaceholderState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  visible: boolean;
  logo?: boolean;
  props: {
    isWorking: boolean;
    status: AgentStatus | null;
    isGenericStatus?: boolean;
    isWaitingForPermission?: boolean;
    modelName?: string | null;
    providerId?: string;
    retryInfo?: { attempt?: number; next?: number; resetsAt?: number };
  };
};

export const thinking: AgentStatus = { key: "chat.agentStatus.thinking" };
export const customProvider = "sharellm";
export const customIcon = "server";
export const thinkingSeed = "d";
export const fixtureLocale = "fr";

const active = { isWorking: true, status: thinking };
const expired = 1_577_836_800;
const countdown = 2 * 86_400_000 + 12 * 3_600_000 + 1_800_000;

const frames: Omit<WorkingPlaceholderState, "direction" | "width" | "height" | "visible">[] = [
  { id: "idle", props: { ...active, isWorking: false } },
  { id: "empty", props: { isWorking: true, status: null } },
  { id: "thinking", props: active },
  { id: "generic", props: { ...active, status: { key: "chat.agentStatus.generic.processing" }, isGenericStatus: true } },
  { id: "permission", props: { ...active, isWaitingForPermission: true } },
  { id: "counted", props: { ...active, modelName: "  Claude Sonnet  ", status: { key: "chat.agentStatus.read.count", count: 2 } } },
  { id: "named", props: { ...active, status: { key: "chat.agentStatus.usingTool", name: "SQLite" } } },
  { id: "thinking-phrase", props: { ...active, status: { ...thinking, seed: thinkingSeed } } },
  { id: "bundled-logo", logo: true, props: { ...active, providerId: "anthropic" } },
  { id: "custom-logo", logo: true, props: { ...active, providerId: customProvider } },
  { id: "no-logo", props: { ...active, providerId: " " } },
  { id: "retry", props: { ...active, isWaitingForPermission: true, retryInfo: {} } },
  { id: "retry-attempt", props: { ...active, retryInfo: { attempt: 2, next: expired } } },
  { id: "retry-countdown", props: { ...active, retryInfo: { attempt: 1, next: countdown } } },
  { id: "retry-countdown-attempt", logo: true, props: { ...active, providerId: "openai", retryInfo: { attempt: 3, next: countdown } } },
  { id: "retry-reset-today", props: { ...active, retryInfo: { next: expired, resetsAt: new Date().setHours(14, 30, 0, 0) } } },
  { id: "retry-reset-later", props: { ...active, retryInfo: { next: expired, resetsAt: new Date(2099, 1, 13, 14, 30).getTime() } } },
  { id: "retry-reset-before-target", props: { ...active, retryInfo: { next: expired, resetsAt: expired * 1000 } } },
  { id: "narrow", logo: true, props: { ...active, providerId: "anthropic", modelName: "Claude Sonnet pour les longues sessions de développement" } },
  { id: "rtl", logo: true, props: { ...active, providerId: "anthropic", modelName: "Claude Sonnet" } },
];

export const workingPlaceholderStates: readonly WorkingPlaceholderState[] = frames.map(({ id, ...state }) => ({
  ...state,
  id: `working-placeholder-${id}`,
  width: id === "narrow" ? 168 : 320,
  height: id === "narrow" ? 64 : 24,
  direction: id === "rtl" ? "rtl" : "ltr",
  visible: id !== "empty" && id !== "idle",
}));
