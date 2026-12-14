import type { SignInMethod } from "@/components/sections/providers/providerAuth";
import type { Integration } from "@/lib/opencode/model";

export const claudeCodeSignInLocale = "fr";

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  read: "loading" | "ready" | "failed" | "cached-failure";
  integrations: Integration[];
  signInMethods: SignInMethod[];
  fallback: "none" | "null" | "not-configured";
  view: "empty" | "command" | "not-configured" | "methods";
};

const anthropic: Integration = {
  id: "anthropic",
  name: "Anthropic",
  connections: [{ type: "credential", id: "fixture-credential", label: "Fixture", method: "oauth" }],
  methods: [],
};
const unrelated: Integration = { ...anthropic, id: "github-copilot", name: "GitHub Copilot" };
const claudeCode: Integration = { id: "claude-code", name: "Claude Code", connections: [], methods: [] };
const external: SignInMethod = { id: "cli", type: "external", label: "Claude Code" };
const oauth: SignInMethod = {
  id: "oauth",
  type: "oauth",
  label: "Connexion à Claude avec un compte Anthropic",
};

function state(
  name: string,
  view: State["view"],
  overrides: Partial<Omit<State, "id" | "view">> = {},
): State {
  return {
    id: `claude-code-sign-in-${name}`,
    width: 360,
    direction: "ltr",
    read: "ready",
    integrations: [],
    signInMethods: [],
    fallback: "none",
    view,
    ...overrides,
  };
}

export const claudeCodeSignInStates = [
  state("loading", "empty", { read: "loading", fallback: "not-configured" }),
  state("disconnected", "not-configured", {
    integrations: [unrelated, claudeCode],
    fallback: "not-configured",
  }),
  state("null-fallback", "empty", { fallback: "null" }),
  state("narrow", "command", { width: 165 }),
  state("rtl", "command", {
    direction: "rtl",
    integrations: [anthropic],
    fallback: "not-configured",
  }),
  state("key-only", "command", {
    integrations: [{ ...claudeCode, methods: [{ type: "key" }] }],
  }),
  state("load-error", "command", { read: "failed", fallback: "not-configured" }),
  state("cached-load-error", "not-configured", {
    read: "cached-failure",
    integrations: [unrelated],
    fallback: "not-configured",
  }),
  state("external", "methods", {
    integrations: [anthropic, { ...claudeCode, methods: [external] }],
    signInMethods: [external],
    fallback: "not-configured",
  }),
  state("oauth", "methods", {
    integrations: [{ ...claudeCode, methods: [{ type: "key" }, oauth] }],
    signInMethods: [oauth],
  }),
] satisfies State[];

export type ClaudeCodeSignInState = State;
