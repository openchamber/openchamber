import type { McpServerStatus } from "@/lib/opencode/model";

type Status = McpServerStatus["status"];
export const mcpServer = (name: string, status: Status): McpServerStatus => ({ name, status });
const auth = mcpServer("docs", { status: "needs_auth", error: "Authorization required" });
const servers = {
  search: mcpServer("search", { status: "connected" }),
  docs: auth,
  archive: mcpServer("archive", { status: "disabled" }),
  reports: mcpServer("reports", { status: "failed", error: "Server refused to start" }),
};

export type McpSectionState = {
  id: string;
  servers: Readonly<Record<string, McpServerStatus>>;
  selectedDirectory?: string;
  preparedChatDirectory?: string | null;
  pinned?: boolean;
  collapsed?: boolean;
  touch?: boolean;
  width?: number;
  direction?: "rtl";
  rejectToggle?: boolean;
  oauth?: "unavailable" | "multiple";
};

export const mcpSectionStates: readonly McpSectionState[] = [
  { id: "base", servers, selectedDirectory: "/proj-a" },
  { id: "empty", servers: {}, selectedDirectory: "/proj-a" },
  { id: "collapsed", servers, selectedDirectory: "/proj-a", collapsed: true },
  { id: "touch", servers, selectedDirectory: "/proj-a", touch: true, width: 330 },
  { id: "rtl", servers: { "توثيق": mcpServer("توثيق", { status: "connected" }), ...servers }, selectedDirectory: "/proj-a", direction: "rtl" },
  { id: "prepared", servers: { fixture: mcpServer("fixture", { status: "disabled" }) }, preparedChatDirectory: "/chats/prepared" },
  { id: "prepare-failed", servers, preparedChatDirectory: null },
  { id: "pinned", servers, selectedDirectory: "/chats/pinned", preparedChatDirectory: "/chats/prepared", pinned: true },
  { id: "toggle-failed", servers, selectedDirectory: "/proj-a", rejectToggle: true },
  { id: "oauth-unavailable", servers, selectedDirectory: "/proj-a", oauth: "unavailable" },
  { id: "oauth-multiple", servers, selectedDirectory: "/proj-a", oauth: "multiple" },
];

export function mcpSectionState(id: string): McpSectionState {
  return mcpSectionStates.find((state) => state.id === id) ?? mcpSectionStates[0];
}
