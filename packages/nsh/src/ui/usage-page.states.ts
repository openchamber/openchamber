import type { QuotaScope } from "@/stores/useQuotaStore";
import type { ProviderResult, UsageWindow } from "@/types";

const timestamp = 1_790_000_000_000;
const windowAt = (usedPercent: number): UsageWindow => ({
  usedPercent, remainingPercent: 100 - usedPercent, windowSeconds: 18_000,
  resetAfterSeconds: null, resetAt: null, resetAtFormatted: null, resetAfterFormatted: null,
});
const base: ProviderResult = {
  providerId: "opencode-go", providerName: "OpenCode Go", ok: true, configured: true, fetchedAt: timestamp, usage: null,
};
const splitBudgets: ProviderResult = {
  ...base, accountLabel: "Personal Go key",
  usage: {
    windows: { "5h": windowAt(25) },
    consoleBudgets: {
      workspace: "Acme Console",
      budgets: [{
        id: "bud_1", limit: 50, spent: 10, usedPercent: 20, reached: false, resetsAt: timestamp + 60_000,
        sharing: "you", kind: "all", perModel: false, vendors: [], models: [], inputPriceAtLeast: null,
      }],
    },
  },
};
const models: ProviderResult = {
  ...base, planLabel: "Pro",
  usage: {
    windows: {},
    models: {
      "muse-spark-1.3-contributor": { windows: { "5h": windowAt(25) } },
      "fixture-невідомий-модель-з-довгою-назвою": { windows: { "5h": windowAt(35) } },
    },
  },
};
export const usageMachineID = "123456789abc";
export const usageMachineName = "Майстерня";
export const usageFrameHeight = 480;
export const usageModelNames = Object.keys(models.usage?.models ?? {});
export type UsagePageState = {
  id: string;
  width?: number;
  direction?: "rtl";
  selected: ProviderResult["providerId"] | null;
  result?: ProviderResult;
  loading?: boolean;
  refreshError?: string;
  reach?: "online" | "needs_update" | "refused" | "unreachable" | "checking";
  unavailable?: QuotaScope["unavailable"];
};
export const usagePageStates: readonly UsagePageState[] = [
  { id: "sources", selected: "opencode-go", result: splitBudgets },
  { id: "empty", selected: null },
  { id: "no-data", selected: "opencode-go" },
  { id: "loading", selected: "opencode-go", result: splitBudgets, loading: true },
  { id: "stale", selected: "opencode-go", result: splitBudgets, refreshError: "Quota read timed out" },
  { id: "error", selected: "opencode-go", result: { ...base, ok: false, error: "Quota read timed out" } },
  { id: "no-windows", selected: "openai", result: { ...base, providerId: "openai", providerName: "OpenAI", accountLabel: "Team account", usage: { windows: {} } } },
  { id: "unconfigured", selected: "opencode-go", result: { ...base, configured: false } },
  { id: "claude", selected: "claude", result: { ...base, providerId: "claude", providerName: "Claude", configured: false } },
  { id: "credentials", selected: "cursor", result: { ...base, providerId: "cursor", providerName: "Cursor", configured: false } },
  { id: "remote-credentials", selected: "cursor", result: { ...base, providerId: "cursor", providerName: "Cursor", configured: false }, reach: "online" },
  { id: "remote-claude", selected: "claude", result: { ...base, providerId: "claude", providerName: "Claude", configured: false }, reach: "online" },
  { id: "offline", selected: "opencode-go", reach: "unreachable" },
  { id: "outdated", selected: "opencode-go", reach: "needs_update" },
  { id: "forbidden", selected: "opencode-go", reach: "refused" },
  { id: "checking", selected: "opencode-go", reach: "checking" },
  { id: "unavailable", selected: "opencode-go", reach: "online", unavailable: "offline" },
  { id: "models", selected: "opencode-go", result: models },
  { id: "zen-models", selected: "opencode", result: { ...models, providerId: "opencode", providerName: "OpenCode Zen" } },
  { id: "narrow", selected: "opencode-go", width: 220, result: splitBudgets },
  { id: "rtl", selected: "opencode-go", direction: "rtl", result: models },
];
export const usageScope = (state: UsagePageState): QuotaScope => ({
  results: state.result ? [state.result] : [], extensionProviders: [], loadedRuntimeKey: null,
  isLoading: state.loading ?? false, isFetchingProvider: {}, lastUpdated: state.result ? timestamp : null,
  error: null, refreshErrors: state.selected && state.refreshError ? { [state.selected]: state.refreshError } : {},
  unavailable: state.unavailable ?? null,
});
