import type { McpServerStatus } from "@/lib/opencode/model";
import type { PermissionRule } from "@/stores/useAgentsStore";

export type AgentPermissionsEditorEnvelope = {
  global: PermissionRule[];
  agent: PermissionRule[];
};

export type AgentPermissionsEditorScenario = {
  agentName: string;
  directory: string;
  envelope: AgentPermissionsEditorEnvelope | null | "pending";
  mcpServers: string[];
  mcpStatus: McpServerStatus[];
  kept?: PermissionRule[];
};

export type AgentPermissionsEditorState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  scenario: AgentPermissionsEditorScenario;
};

const rule = (action: string, resource: string, effect: PermissionRule["effect"]): PermissionRule => ({ action, resource, effect });

const configuredEnvelope: AgentPermissionsEditorEnvelope = {
  global: [rule("shell", "*", "deny")],
  agent: [
    rule("*", "*", "ask"),
    rule("shell", "*", "ask"),
    rule("shell", "git status *", "allow"),
    rule("shell", "git push *", "deny"),
    rule("read", "*", "deny"),
    rule("playwright_click", "*", "ask"),
    rule("github_*", "*", "allow"),
  ],
};

const configuredStatus: McpServerStatus[] = [
  { name: "github", status: { status: "connected" } },
  { name: "linear", status: { status: "needs_auth", error: "unauthorized" } },
];

const configured = (agentName: string): AgentPermissionsEditorScenario => ({
  agentName,
  directory: `/fixture/agent-permissions/${agentName}`,
  envelope: configuredEnvelope,
  mcpServers: ["github", "linear", "sentry"],
  mcpStatus: configuredStatus,
});

export const LONG_CUSTOM_KEY = "my_extremely_long_custom_plugin_permission_key_that_has_to_wrap_somewhere";

export const agentPermissionsEditorStates: readonly AgentPermissionsEditorState[] = [
  { id: "agent-permissions-editor-base", width: 560, direction: "ltr", scenario: configured("reviewer") },
  {
    id: "agent-permissions-editor-empty",
    width: 560,
    direction: "ltr",
    scenario: {
      agentName: "plain",
      directory: "/fixture/agent-permissions/plain",
      envelope: { global: [rule("shell", "*", "deny"), rule("external_directory", "*", "ask")], agent: [] },
      mcpServers: [],
      mcpStatus: [],
    },
  },
  {
    id: "agent-permissions-editor-long",
    width: 560,
    direction: "ltr",
    scenario: {
      agentName: "long",
      directory: "/fixture/agent-permissions/long",
      envelope: {
        global: [],
        agent: [
          rule("*", "*", "deny"),
          rule(LONG_CUSTOM_KEY, "*", "allow"),
          rule("edit", "*", "allow"),
          rule("edit", "src/**/*.generated.ts", "deny"),
        ],
      },
      mcpServers: ["сервер-документації-компанії", "خادم-المستندات"],
      mcpStatus: [
        { name: "сервер-документації-компанії", status: { status: "failed", error: "offline" } },
        { name: "خادم-المستندات", status: { status: "pending" } },
      ],
    },
  },
  {
    id: "agent-permissions-editor-loading",
    width: 560,
    direction: "ltr",
    scenario: { agentName: "loading", directory: "/fixture/agent-permissions/loading", envelope: "pending", mcpServers: [], mcpStatus: [] },
  },
  {
    id: "agent-permissions-editor-load-failed",
    width: 560,
    direction: "ltr",
    scenario: { agentName: "missing", directory: "/fixture/agent-permissions/missing", envelope: null, mcpServers: [], mcpStatus: [] },
  },
  {
    id: "agent-permissions-editor-patterns-only",
    width: 560,
    direction: "ltr",
    scenario: {
      agentName: "patterns-only",
      directory: "/fixture/agent-permissions/patterns-only",
      envelope: {
        global: [rule("*", "*", "deny")],
        agent: [
          rule("webfetch", "https://*.internal.example.com/*", "deny"),
          rule("playwright_click", "https://staging.*", "allow"),
        ],
      },
      mcpServers: ["docs"],
      mcpStatus: [{ name: "docs", status: { status: "disabled" } }],
    },
  },
  {
    id: "agent-permissions-editor-kept",
    width: 560,
    direction: "ltr",
    scenario: { ...configured("reviewer-kept"), kept: [rule("*", "*", "deny"), rule("grep", "*", "allow")] },
  },
  { id: "agent-permissions-editor-narrow", width: 320, direction: "ltr", scenario: configured("reviewer-narrow") },
  { id: "agent-permissions-editor-rtl", width: 560, direction: "rtl", scenario: configured("reviewer-rtl") },
];
