import type { Integration, IntegrationOAuthMethod } from "@/lib/opencode/model";

const prefix = "mcp-o-auth-sign-in";
export const mcpOAuthSignInIDs = {
  state: (name: string) => `${prefix}-${name}`,
  frame: (id: string) => `${id}-frame`,
  method: (id: string, method: string) => `${id}-${method}`,
  part: (id: string, method: string, part: string) => `${id}-${method}-${part}`,
};

const oauthMethod = (id: string, label: string, fieldTitle: string): IntegrationOAuthMethod => ({
  id,
  type: "oauth",
  label,
  form: [{ type: "string", key: "workspace", title: fieldTitle, required: true }],
});

const personal = oauthMethod("personal", "Personal account", "Workspace");
const work = oauthMethod("work", "Work account", "Organization");
const apiKey = { type: "key", label: "API key" } as const;

type StateOptions = {
  width?: number;
  direction?: "ltr" | "rtl";
  directory?: string | null;
  methods?: Integration["methods"];
  autoStart?: boolean;
  showStartButton?: boolean;
  connectLabel?: string;
};

function state(name: string, options: StateOptions = {}) {
  const id = mcpOAuthSignInIDs.state(name);
  const serverName = `docs-${name}`;
  const directory = options.directory === undefined ? `/projects/${serverName}` : options.directory;
  const integration: Integration | null = options.methods === undefined ? null : {
    id: `mcp_${serverName}`,
    name: serverName,
    metadata: { source: "mcp" },
    methods: options.methods,
    connections: [],
  };
  return {
    id,
    width: options.width ?? 320,
    direction: options.direction ?? "ltr",
    integration,
    props: { serverName, directory, autoStart: options.autoStart, showStartButton: options.showStartButton, connectLabel: options.connectLabel },
    visible: integration?.methods.some((method) => method.type === "oauth") ?? false,
  };
}

export const mcpOAuthSignInStates = [
  state("base", { directory: null, methods: [apiKey, personal] }),
  state("loading"),
  state("unavailable", { methods: [apiKey] }),
  state("hidden", { methods: [personal], showStartButton: false }),
  state("auto-start", { methods: [personal], autoStart: true, showStartButton: false }),
  state("choice", { methods: [personal, work], autoStart: true, showStartButton: false }),
  state("narrow", { width: 190, methods: [oauthMethod("personal", "Personal account for the shared documentation workspace", "Workspace")] }),
  state("rtl", {
    direction: "rtl",
    methods: [oauthMethod("work", "حساب العمل لفريق التوثيق", "مساحة العمل")],
    connectLabel: "تسجيل الدخول مرة أخرى",
    showStartButton: true,
  }),
];
