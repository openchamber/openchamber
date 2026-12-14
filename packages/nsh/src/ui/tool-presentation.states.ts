import type { GuestToolRule } from "@/lib/guests/tool-presentation";

export type ToolPresentationState = { id: string; tool: string; presentation?: GuestToolRule };

const rule = (match: string, icon: string): GuestToolRule => ({ match, icon, guestId: "acme-guest", prefix: "", wildcard: false, linkSettings: {} });

export const toolPresentationStates: readonly ToolPresentationState[] = [
  ...[
    "read", "edit", "write", "bash", "glob", "grep", "webfetch", "todowrite", "skill", "subagent", "question", "reasoning",
    "linear_list_issues", "openchamber_render", "opencode_session", "git_status", "plan_exit", "unknown-tool",
  ].map((tool) => ({ id: `tool-${tool.replace(/_/g, "-")}`, tool })),
  { id: "tool-guest-sprite", tool: "acme_docs", presentation: rule("acme_docs", "book") },
  { id: "tool-guest-host-icon", tool: "bash", presentation: rule("bash", "linear") },
  { id: "tool-guest-svg", tool: "acme_deploy", presentation: rule("acme_deploy", "icons/deploy.svg") },
];
