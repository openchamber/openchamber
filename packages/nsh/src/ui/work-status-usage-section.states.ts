import type { ProviderResult, QuotaProviderId } from "@/types";

export type WorkStatusUsageSectionFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  results: ProviderResult[];
  stale?: boolean;
};

const failed = (providerId: QuotaProviderId, providerName: string, error: string, extra: Partial<ProviderResult> = {}): ProviderResult => ({
  providerId,
  providerName,
  ok: false,
  configured: true,
  error,
  usage: null,
  fetchedAt: 0,
  ...extra,
});

export const workStatusUsageSectionStates: readonly WorkStatusUsageSectionFixtureState[] = [
  {
    id: "work-status-usage-section",
    width: 320,
    direction: "ltr",
    results: [
      failed("claude", "Claude", "Sign in again to read usage.", { accountLabel: "work@example.com", accountSource: "claude-code" }),
      failed("codex", "Codex", "Usage is not available for this plan."),
    ],
  },
  { id: "work-status-usage-section-stale", width: 320, direction: "ltr", stale: true, results: [failed("codex", "Codex", "Usage is not available for this plan.")] },
  { id: "work-status-usage-section-empty", width: 320, direction: "ltr", results: [] },
  {
    id: "work-status-usage-section-long",
    width: 320,
    direction: "ltr",
    results: [failed("claude", "Claude", "A provider message long enough to truncate at the end of the row before the edge", { accountLabel: "an-account-label-long-enough@example.com" })],
  },
  { id: "work-status-usage-section-narrow", width: 200, direction: "ltr", results: [failed("codex", "Codex", "Usage is not available for this plan.")] },
  { id: "work-status-usage-section-rtl", width: 320, direction: "rtl", results: [failed("codex", "Codex", "Usage is not available for this plan.")] },
];

export function workStatusUsageSectionState(unit: string | undefined) {
  return workStatusUsageSectionStates.find(({ id }) => id === unit) ?? workStatusUsageSectionStates[0];
}
