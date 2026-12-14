import type { SignInSuggestion } from "@/lib/account/signIns";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";

const github = unknownProviderDescriptor("github");
const gitlab = unknownProviderDescriptor("gitlab");
export const signInProviderDescriptors = [
  { ...github, label: "GitHub", instances: { ...github.instances, defaultInstance: "github.com", legacyFlow: { instance: "github.com", kind: "github-com-device" as const } } },
  { ...gitlab, label: "GitLab", instances: { ...gitlab.instances, defaultInstance: "https://gitlab.com" } },
];

const signingIn: SignInSuggestion[] = [
  { provider: "github", account: "alex", label: "alex", instance: "github.com", devices: ["desktop"], machines: ["Studio"], unnamedMachines: 0, action: { type: "source-control", provider: "github", instance: "github.com" } },
  { provider: "gitlab", account: "review", label: "Обліковий запис для перевірки змін", instance: "https://code.example.test/", devices: ["desktop", "laptop"], machines: ["Studio"], unnamedMachines: 1, action: { type: "source-control", provider: "gitlab", instance: "https://code.example.test/" } },
  { provider: "unknown-forge", account: "unknown", label: "Unknown host", instance: null, devices: ["desktop"], machines: ["Studio"], unnamedMachines: 0, action: { type: "source-control", provider: "unknown-forge", instance: null } },
  { provider: "linear", account: "product", label: "Product", instance: null, devices: ["desktop"], machines: ["Studio"], unnamedMachines: 0, action: { type: "linear" } },
  { provider: "claude-code", account: "cli", label: "CLI", instance: null, devices: ["desktop"], machines: ["Studio"], unnamedMachines: 0, action: { type: "claude-cli" } },
  { provider: "openai", account: "model", label: "Model account", instance: null, devices: ["desktop"], machines: ["Studio"], unnamedMachines: 0, action: { type: "opencode", integrationId: "openai", methodId: "browser" } },
];

export const signInsHereTooStates = [
  { id: "sign-ins-here-too-empty", width: 520, direction: "ltr", logins: [], mode: "ready" },
  { id: "sign-ins-here-too-ready", width: 520, direction: "ltr", logins: signingIn, mode: "ready" },
  { id: "sign-ins-here-too-narrow", width: 260, direction: "ltr", logins: signingIn, mode: "ready" },
  { id: "sign-ins-here-too-rtl", width: 400, direction: "rtl", logins: signingIn, mode: "ready" },
  { id: "sign-ins-here-too-source-loading", width: 520, direction: "ltr", logins: signingIn, mode: "loading" },
  { id: "sign-ins-here-too-no-runtime", width: 520, direction: "ltr", logins: signingIn, mode: "unsupported" },
  { id: "sign-ins-here-too-oauth-preparing", width: 520, direction: "ltr", logins: signingIn, mode: "pending" },
] as const;
