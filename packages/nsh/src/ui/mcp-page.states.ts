import { MCP_DRAFT_OAUTH_UNSET } from "@/components/sections/mcp/mcpDraft";
import type { Integration, McpServerStatus } from "@/lib/opencode/model";
import type { McpDraft } from "@/stores/useMcpConfigStore";

export const mcpDirectory = "/workspace/mcp";
export const mcpName = "docs";
export const mcpUrl = "https://docs.example.test/mcp";
export const mcpStatusError = "Authorization expired for this fixture.";
export const mcpDraft: McpDraft = { ...MCP_DRAFT_OAUTH_UNSET, name: mcpName, scope: "user", type: "remote", command: [], cwd: "", url: mcpUrl, environment: [], headers: [], oauthAuthServerMetadataUrl: "", protocol: "auto", timeoutStartup: "", timeoutCatalog: "", timeoutExecution: "", codemode: "default", pool: "default", disabled: false };
const local: McpDraft = { ...mcpDraft, type: "local", url: "", command: ["fixture-tool", "--help"] };
type State = { id: string; width: number; rtl: boolean; form: McpDraft | null; isNew: boolean; legacy: boolean; status: McpServerStatus["status"]; methods: number; saved: boolean; policyBlocked: boolean; hasCheckout: boolean; hold: boolean };
const failed = { status: "failed", error: mcpStatusError } as const;
const needsAuth = { status: "needs_auth", error: mcpStatusError } as const;
const state = (id: string, changes: Partial<State> = {}): State => ({ id: `mcp-page-${id}`, width: 760, rtl: false, form: mcpDraft, isNew: false, legacy: false,
  status: { status: "connected" }, methods: 0, saved: false, policyBlocked: false, hasCheckout: true, hold: false, ...changes });
export const mcpPageStates = [
  state("base"), state("grid", { form: null }), state("new", { form: { ...local, name: "docs", command: [] }, isNew: true }),
  state("new-without-checkout", { form: { ...local, name: "docs", command: [] }, isNew: true, hasCheckout: false }),
  state("local", { form: local, status: failed }), state("env", { form: { ...local, environment: [{ key: "FIXTURE_VARIABLE", value: "fixture-only" }] } }),
  state("connected-oauth", { methods: 1 }), state("connected-multi-oauth", { methods: 2 }), state("failed", { status: failed }),
  state("sign-in-again", { status: failed, methods: 1 }), state("needs-auth", { status: needsAuth, methods: 1 }),
  state("saved-credential", { status: failed, methods: 1, saved: true }), state("saved-needs-auth", { status: needsAuth, methods: 1, saved: true }),
  state("disabled", { form: { ...mcpDraft, disabled: true }, status: failed, methods: 1, saved: true }),
  state("legacy", { legacy: true }), state("echo", { hold: true }), state("narrow", { width: 340 }), state("rtl", { rtl: true }),
];
export const mcpEchoUrl = "https://older.test";
export const mcpPageState = (id: string) => mcpPageStates.find((item) => item.id === id) ?? mcpPageStates[0];
export const mcpIntegration = (count: number, hasSaved: boolean): Integration => ({
  id: "mcp_fixture", name: mcpName, metadata: { source: "mcp" },
  methods: ["Personal account", "Work account"].slice(0, count).map((label, index) => ({ id: index ? "work" : "personal", type: "oauth", label })),
  connections: hasSaved ? [{ type: "credential", id: "fixture-credential-id", label: "Fixture account", method: "oauth" }] : [],
});
