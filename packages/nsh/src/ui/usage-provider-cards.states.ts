import type { UsageProviderGroup } from "@/components/usage/usageGroups";
import type { UsageWindow } from "@/types";

export type UsageProviderCardsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  displayMode: "usage" | "remaining";
  groups: UsageProviderGroup[];
};

const window = (usedPercent: number | null, valueLabel: string | undefined, resetAfterFormatted: string | null): UsageWindow => ({
  usedPercent,
  remainingPercent: usedPercent === null ? null : 100 - usedPercent,
  windowSeconds: null,
  resetAfterSeconds: null,
  resetAt: null,
  resetAtFormatted: null,
  resetAfterFormatted,
  valueLabel,
});

const groups: UsageProviderGroup[] = [
  {
    providerId: "claude",
    providerName: "Claude",
    planLabel: "max",
    accountLabel: "bo@example.com",
    providers: ["anthropic"],
    rows: [
      { key: "five-hour", label: "5h", window: window(42, "42%", "in 2h 10m") },
      { key: "weekly", label: "Week", subtitle: "Opus", window: window(86, "86%", "in 3d") },
    ],
    status: null,
  },
  {
    providerId: "codex",
    providerName: "Codex",
    providers: ["openai"],
    rows: [{ key: "weekly", label: "Week", window: window(55, "55%", null) }],
    status: "Updated a while ago",
  },
  { providerId: "openrouter", providerName: "OpenRouter", providers: ["openrouter"], rows: [], status: "Nothing reported" },
];

export const usageProviderCardsStates: readonly UsageProviderCardsState[] = [
  { id: "usage-provider-cards-usage", width: 320, direction: "ltr", displayMode: "usage", groups },
  { id: "usage-provider-cards-narrow", width: 200, direction: "ltr", displayMode: "usage", groups },
  { id: "usage-provider-cards-rtl", width: 320, direction: "rtl", displayMode: "usage", groups },
];

export const usageProviderRowIds = (state: UsageProviderCardsState): string[] =>
  state.groups.flatMap((group) => [`${state.id}-group-${group.providerId}`, ...group.rows.map((row) => `${state.id}-row-${group.providerId}-${row.key}`)]);
