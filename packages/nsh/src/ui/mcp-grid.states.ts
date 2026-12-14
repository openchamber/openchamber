import type { McpServerStatus } from "@/lib/opencode/model";
import type { selectMcpServersForDirectory } from "@/stores/useMcpConfigStore";

type Server = ReturnType<typeof selectMcpServersForDirectory>[number];

export type McpGridState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  directory: string;
  configsLoaded: boolean;
  configFailed?: boolean;
  servers: Server[];
  statuses: Record<string, McpServerStatus>;
  blocked?: string[];
  query?: string;
  pickedProject?: boolean;
  refreshError?: string;
  deleteOutcome?: "failed" | "reload-failed" | "pending";
};

export const mcpGridRemote: Server = { name: "docs", scope: "user", type: "remote", url: "https://docs.example.invalid/mcp" };
const local: Server = { name: "workspace", scope: "project", type: "local", command: ["workspace-mcp", "--stdio"] };
const status = (name: string, value: McpServerStatus["status"]): McpServerStatus => ({ name, status: value });
const defaults = {
  docs: status("docs", { status: "connected" }),
  opencode_console: status("opencode_console", { status: "connected" }),
};

function state(name: string, overrides: Partial<McpGridState> = {}): McpGridState {
  return {
    id: `mcp-grid-${name}`, width: 380, height: 185, direction: "ltr", directory: `/workspace/${name}`,
    configsLoaded: true, servers: [mcpGridRemote], statuses: defaults, ...overrides,
  };
}

export const mcpGridStates = [
  state("empty", { servers: [], statuses: {} }),
  state("catalogue-pending", { configsLoaded: false, servers: [] }),
  state("configured-and-runtime"),
  state("config-failed", { configFailed: true, configsLoaded: false, servers: [] }),
  state("config-failed-with-cache", { configFailed: true }),
  state("search-local-command", { servers: [local, mcpGridRemote], query: "stdio" }),
  state("search-remote-url", { servers: [local, mcpGridRemote], query: "example.invalid" }),
  state("search-none", { query: "this does not match" }),
  state("search-whitespace", { query: "  " }),
  state("runtime-disabled", { servers: [], statuses: { off: status("off", { status: "disabled" }) } }),
  state("missing-status", { servers: [{ name: "new-mcp-server", type: "local", command: [] }], statuses: {} }),
  state("catalogue", {
    width: 600, height: 650, pickedProject: true,
    servers: [
      mcpGridRemote, local, { ...mcpGridRemote, name: "failed" }, { ...mcpGridRemote, name: "waiting" },
      { ...mcpGridRemote, name: "off", disabled: true }, { ...mcpGridRemote, name: "blocked", disabled: true },
    ],
    blocked: ["blocked"],
    statuses: {
      ...defaults,
      workspace: status("workspace", { status: "needs_auth", error: "Authorization required" }),
      failed: status("failed", { status: "failed", error: "Connection failed" }),
      waiting: status("waiting", { status: "pending" }),
      blocked: status("blocked", { status: "connected" }),
    },
  }),
  state("wide", { width: 810, height: 340, pickedProject: true, servers: [mcpGridRemote, local] }),
  state("narrow", { width: 275, servers: [{ ...mcpGridRemote, name: "Довга назва локального підключення" }] }),
  state("rtl", { direction: "rtl", servers: [{ ...local, name: "مساحة العمل" }] }),
  state("refresh-error", { refreshError: "Could not refresh this workspace" }),
  state("delete-failed", { deleteOutcome: "failed" }),
  state("delete-reload-failed", { deleteOutcome: "reload-failed" }),
  state("delete-pending", { deleteOutcome: "pending" }),
];

export function mcpGridCases(selected?: string) {
  return mcpGridStates.filter(({ id, pickedProject, refreshError, deleteOutcome }) => selected
    ? id === selected : !pickedProject && !refreshError && !deleteOutcome);
}

export function mcpGridColumns(states: readonly McpGridState[]) {
  const split = Math.ceil(states.length / 3);
  return [states.slice(0, split), states.slice(split, split * 2), states.slice(split * 2)];
}
