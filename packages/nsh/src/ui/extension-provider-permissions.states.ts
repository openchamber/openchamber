import type { InstalledGuest } from "@/lib/guests/types";

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { guest: InstalledGuest };
};

const guest: InstalledGuest = {
  id: "fixture-extension",
  name: "Fixture Extension",
  icon: "",
  capabilities: { requested: [], granted: [] },
};

const quota = { providers: ["anthropic", "openai"] };
const all: InstalledGuest = {
  ...guest,
  quota,
  capabilities: { requested: ["opencode", "providerAccounts"], granted: ["opencode", "providerAccounts"] },
};

function state(
  name: string,
  guest: InstalledGuest,
  width = 1184,
  direction: State["direction"] = "ltr",
): State {
  return { id: `extension-provider-permissions-${name}`, width, direction, props: { guest } };
}

export const extensionProviderPermissionsStates = [
  state("empty", guest),
  state("quota-no-providers", { ...guest, quota: { providers: [] } }),
  state("opencode-requested", { ...guest, capabilities: { requested: ["opencode"], granted: [] } }),
  state("accounts-requested", { ...guest, capabilities: { requested: ["providerAccounts"], granted: [] } }),
  state("granted-only", { ...guest, capabilities: { requested: [], granted: ["opencode", "providerAccounts"] } }),
  state("accounts-granted", {
    ...guest,
    capabilities: { requested: ["providerAccounts"], granted: ["providerAccounts"] },
  }),
  state("all", all),
  state("narrow", {
    ...guest,
    quota: { providers: ["anthropic", "openai", "google", "openrouter", "github-copilot", "amazon-bedrock", "mistral"] },
  }, 400),
  state("rtl", all, 1184, "rtl"),
];
