import { host, platform, View } from "nsh";

import type { UsageProviderGroup } from "@/components/usage/usageGroups";
import { QUOTA_PROVIDERS } from "@/lib/quota/providers";

import { WorkStatusUsageSection, type WorkStatusUsage } from "../../src/ui/work-status-usage-section";
import { workStatusUsageSectionState, type WorkStatusUsageSectionFixtureState } from "../../src/ui/work-status-usage-section.states";
import { probe } from "../probe";

const NO_ROWS: UsageProviderGroup["rows"] = [];

const usageOf = (state: WorkStatusUsageSectionFixtureState): WorkStatusUsage => ({
  machine: null,
  groups: state.results.map((result) => ({
    providerId: result.providerId,
    providerName: QUOTA_PROVIDERS.find((meta) => meta.id === result.providerId)?.name ?? result.providerName,
    planLabel: result.planLabel,
    accountLabel: result.accountLabel,
    accountSource: result.accountSource,
    providers: [],
    rows: NO_ROWS,
    status: result.error ?? null,
  })),
  displayMode: "usage",
  resetDisplay: "absolute",
  selectedModels: {},
  isLoading: false,
  loadedRuntimeKey: "local",
  stale: state.stale === true,
  dropdownProviderIds: state.results.map((result) => result.providerId),
  fetchQuotas: (ids) => probe(`${state.id}:fetchQuotas:${ids.join(",")}`)(),
  isVSCode: false,
  hasSeveralReadableAccounts: false,
  accounts: null,
  refreshAccounts: probe(`${state.id}:refreshAccounts`),
  limitResets: { lists: {}, refresh: () => Promise.resolve() },
  quotaProviders: QUOTA_PROVIDERS,
  enterpriseLocked: false,
  openProviderAccounts: (id) => probe(`${state.id}:openProviderAccounts:${id ?? ""}`)(),
  format: {
    compactQuotaValueLabel: (label) => label,
    formatQuotaWindowValueLabel: () => "-",
    formatQuotaResetShort: () => "",
    formatQuotaResetRelative: () => null,
    formatQuotaResetLabel: () => "",
    isExtensionQuotaProviderId: (id) => id.startsWith("ext-"),
    usageRows: () => [],
  },
});

export function WorkStatusUsageSectionFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = workStatusUsageSectionState(String(host.params.state ?? host.params.unit ?? ""));
  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
        <WorkStatusUsageSection testID={state.id} directory={null} visible={false} usage={usageOf(state)} />
      </View>
    </View>
  );
}
