import type { Agent } from "@/lib/opencode/model";

export type MobileAgentButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  sessionAgentName?: string;
  noSession?: boolean;
  restingAgentColor?: string;
  catalog?: "pending" | "missing";
};

export const mobileAgentButtonRoster: Agent[] = [
  { id: "build", name: "build", displayName: "Build", mode: "primary", hidden: false, permissions: [], request: { settings: {}, headers: {}, body: {} } },
  { id: "audit", name: "audit", displayName: "Audit", color: "#a676e8", mode: "primary", hidden: false, permissions: [], request: { settings: {}, headers: {}, body: {} } },
];

export const mobileAgentButtonStates: readonly MobileAgentButtonState[] = [
  { id: "mobile-agent-button-base", width: 320, direction: "ltr" },
  { id: "mobile-agent-button-selected", width: 320, direction: "ltr", sessionAgentName: "build" },
  { id: "mobile-agent-button-pending", width: 320, direction: "ltr", sessionAgentName: "build", catalog: "pending" },
  { id: "mobile-agent-button-custom", width: 320, direction: "ltr", sessionAgentName: "audit", restingAgentColor: "color-mix(in oklab, #a676e8 55%, var(--muted-foreground))" },
  { id: "mobile-agent-button-new-draft", width: 320, direction: "ltr", sessionAgentName: "audit", noSession: true },
  { id: "mobile-agent-button-unavailable", width: 320, direction: "ltr", sessionAgentName: "review", catalog: "missing" },
  { id: "mobile-agent-button-narrow", width: 136, direction: "ltr", sessionAgentName: "révision des changements et des dépendances du projet", catalog: "missing" },
  { id: "mobile-agent-button-rtl", width: 320, direction: "rtl", sessionAgentName: "review", catalog: "missing" },
];

export const mobileAgentButtonEmpty = { id: "mobile-agent-button-empty", width: 320, direction: "ltr" } satisfies MobileAgentButtonState;
export const mobileAgentButtonAuto = { id: "mobile-agent-button-auto", width: 320, direction: "ltr" } satisfies MobileAgentButtonState;
