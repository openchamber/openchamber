type McpRuntimeStatusBadgeState = {
  id: string;
  status: string | undefined;
  enabled: boolean;
  variant?: "compact" | "pill";
};

const states = [
  { id: "connected", status: "connected", enabled: true },
  { id: "failed", status: "failed", enabled: true },
  { id: "needs-auth", status: "needs_auth", enabled: true },
  { id: "blocked", status: "blocked", enabled: true },
  { id: "unknown", status: "unknown", enabled: true },
  { id: "disabled", status: "connected", enabled: false },
  { id: "no-status", status: undefined, enabled: true },
];

export const mcpRuntimeStatusBadgeStates: McpRuntimeStatusBadgeState[] = [
  ...states.map((state) => ({ ...state, id: `compact-${state.id}` })),
  ...states.map((state) => ({ ...state, id: `pill-${state.id}`, variant: "pill" as const })),
];
