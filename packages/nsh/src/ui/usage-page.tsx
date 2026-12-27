import { computed, effect, Image, signal, Text, untracked, View } from "nsh";

import { selectVisibleModelNames, toggleVisibleModel } from "@/components/usage/usageModelSelection";
import type { MachineUnavailableReason } from "@/components/sections/shared/SettingsMachineUnavailable";
import type { useUsageMachine } from "@/components/sections/usage/useUsageMachine";
import type { QuotaScope } from "@/stores/useQuotaStore";
import { dominantTextDirection } from "@/lib/i18n/textDirection";
import { getAllModelFamilies, groupModelsByFamilyWithGetter, sortModelFamilies } from "@/lib/quota/model-families";
import type { QuotaProviderId } from "@/types";

import { memo } from "../state/bind";
import { t, template } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { formatTimeForPreference } from "../lib/timeFormat";
import type { TimeFormatPreference } from "../lib/timeFormat";
import { ClaudeCodeSignIn } from "./claude-code-sign-in";
import type { ClaudeCodeSignInLookup } from "./claude-code-sign-in";
import { waitingBlink } from "./clock";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";
import { ConsoleBudgetsSection } from "./console-budgets-section";
import { icons } from "./icons";
import { QuotaCredentials } from "./quota-credentials";
import type { QuotaCredentialsProps } from "./quota-credentials";
import { QuotaProviderLogo } from "./quota-provider-logo";
import { SettingsMachineUnavailable } from "./settings-machine-unavailable";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsCheckboxRow, SettingsSection } from "./settings-section";
import { UsageCard } from "./usage-card";
import type { UsageCardProps } from "./usage-card";

export type UsagePageProps = {
  testID?: string;
  usageMachine?: ReturnType<typeof useUsageMachine>;
  scope?: Pick<QuotaScope, "results" | "isLoading" | "lastUpdated" | "refreshErrors" | "loadedRuntimeKey" | "unavailable">;
  providers?: readonly { id: QuotaProviderId; name: string }[];
  selectedProviderId?: QuotaProviderId | null;
  setSelectedProvider?: (provider: QuotaProviderId | null) => void;
  dropdownProviderIds?: readonly QuotaProviderId[];
  setProviderInDropdown?: (provider: QuotaProviderId, enabled: boolean) => string[];
  selectedModels?: Record<string, string[]>;
  setSelectedModels?: (provider: QuotaProviderId, modelNames: string[]) => void;
  applyDefaultSelections?: (provider: QuotaProviderId, modelNames: string[]) => void;
  persistSettings?: (settings: { usageDropdownProviders?: string[]; usageSelectedModels?: Record<string, string[]> }) => void;
  timeFormatPreference?: TimeFormatPreference;
  display?: Required<Pick<UsageCardProps, "displayMode" | "resetDisplay" | "format">>;
  runtimeFetch?: QuotaCredentialsProps["runtimeFetch"];
  claudeLookup?: ClaudeCodeSignInLookup;
  onClaudeSignedIn?: () => void;
  onRetryMachine?: (machine: string) => void;
};

const content = <T,>(value: T) => JSON.stringify(value, (key, entry) => (key === "resetAfterSeconds" ? undefined : entry));
const sameContentToday = () => {
  let day = new Date().toDateString();
  return <T,>(previous: T, next: T) => {
    const last = day;
    day = new Date().toDateString();
    return previous === next || day === last && content(previous) === content(next);
  };
};
const part = (root: string | undefined, name: string) => root ? `${root}-${name}` : undefined;
const NO_BUDGETS: Parameters<typeof ConsoleBudgetsSection>[0]["consoleBudgets"] = { workspace: null, budgets: [] };
const DIVIDER = "border-t border-surface-subtle";
const WARNING = "mb-8 rounded-lg bg-status-warning-background px-4 py-3";
const WARNING_TITLE = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-status-warning";
const WARNING_DESCRIPTION = "mt-1 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning";

function OwnDirectionText(props: { text: string; class: string }) {
  const direction = () => dominantTextDirection(props.text.match(/\p{L}/u)?.[0]) ?? "ltr";
  return <Text class={`text-start ${props.class}`} style={{ direction: direction(), writingDirection: direction() }}>{props.text}</Text>;
}

export function UsagePage(props: UsagePageProps) {
  const selected = memo(() => props.selectedProviderId ?? null);
  const machine = memo(() => props.usageMachine?.machine ?? null);
  const online = memo(() => props.usageMachine?.online ?? true);
  const machineName = () => props.usageMachine?.name ?? machine() ?? "";
  const result = computed(() => props.scope?.results.find(({ providerId }) => providerId === selected()));
  const known = memo(() => result() !== undefined);
  const configured = memo(() => result()?.configured === true);
  const usage = memo(() => result()?.usage, sameContentToday());
  const windows = computed(() => Object.entries(usage()?.windows ?? {}));
  const hasWindows = memo(() => windows().length > 0);
  const hasBudgets = memo(() => usage()?.consoleBudgets !== undefined);
  const account = memo(() => result()?.accountLabel);
  const providerName = () => props.providers?.find(({ id }) => id === selected())?.name ?? selected() ?? t("settings.usage.sidebar.title");
  const isGo = () => selected() === "opencode-go";
  const loading = memo(() => props.scope?.isLoading === true);
  const blink = waitingBlink(loading);
  const models = computed(() => Object.entries(usage()?.models ?? {})
    .map(([name, value]) => ({ name, entries: Object.entries(value.windows) }))
    .filter(({ entries }) => entries.length > 0));
  const modelsByFamily = computed(() => {
    const provider = selected();
    return provider ? groupModelsByFamilyWithGetter(models(), (model) => model.name, provider) : new Map<string | null, ReturnType<typeof models>>();
  });
  const families = computed(() => {
    const provider = selected();
    return provider ? sortModelFamilies(getAllModelFamilies(provider)) : [];
  });
  const modelNames = computed(() => models().map(({ name }) => name));
  const selectedNames = (provider: QuotaProviderId) => props.selectedModels?.[provider] ?? [];
  const visibleModels = computed(() => {
    const provider = selected();
    return new Set(provider ? selectVisibleModelNames(provider, modelNames(), selectedNames(provider)) : []);
  });
  const collapsedFamilies = signal<ReadonlySet<string>>(new Set());

  effect(() => {
    const provider = selected();
    const results = props.scope?.results;
    const providers = props.providers;
    if (!results?.length || provider && (!props.scope?.loadedRuntimeKey || providers?.some(({ id }) => id === provider))) return;
    const next = results.find((entry) => entry.configured)?.providerId ?? providers?.[0]?.id ?? null;
    if (provider !== next) untracked(() => props.setSelectedProvider?.(next));
  });
  effect(() => {
    const provider = selected();
    const names = modelNames();
    if (provider && names.length) untracked(() => props.applyDefaultSelections?.(provider, names));
  });

  const rowEnabled = () => props.dropdownProviderIds?.some((id) => id === selected()) ?? false;
  const toggleRow = (enabled: boolean) => {
    const provider = selected();
    if (!provider) return;
    const usageDropdownProviders = props.setProviderInDropdown?.(provider, enabled);
    if (usageDropdownProviders) void props.persistSettings?.({ usageDropdownProviders });
  };
  const toggleModel = (modelName: string) => {
    const provider = selected();
    if (!provider || visibleModels().size === 1 && visibleModels().has(modelName)) return;
    const next = toggleVisibleModel(provider, modelNames(), selectedNames(provider), modelName);
    props.setSelectedModels?.(provider, next);
    void props.persistSettings?.({ usageSelectedModels: { ...props.selectedModels, [provider]: next } });
  };
  const isClaude = memo(() => selected() === "claude");
  const credentials = memo(() => {
    const provider = selected();
    return provider === "exe-dev" || provider === "cursor" || provider === "zenmux" ? provider : null;
  });
  const unavailable = memo((): MachineUnavailableReason | null => {
    if (!machine()) return null;
    if (online()) return props.scope?.unavailable ?? null;
    const reach = props.usageMachine?.reach;
    return reach === "checking" ? null : reach === "needs_update" ? "outdated" : reach === "refused" ? "forbidden" : "offline";
  });
  const refreshError = memo(() => {
    const provider = selected();
    const error = provider ? props.scope?.refreshErrors[provider] : null;
    return error ? usage() ? t("header.services.usageRefreshFailedStale", { error }) : error : result()?.configured ? result()?.error : null;
  });
  const lastUpdated = () => {
    const timestamp = props.scope?.lastUpdated;
    return timestamp ? formatTimeForPreference(timestamp, props.timeFormatPreference ?? "auto", { fallback: "-" }) : "-";
  };
  const description = () => {
    const plan = result()?.planLabel;
    const label = account();
    if (loading()) return <Text class={`text-[12.5px] leading-[18.75px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[21px] text-muted-foreground ${blink() ? "opacity-40" : ""}`}>{t("settings.usage.page.header.refreshing")}</Text>;
    if (plan) return t("settings.usage.page.header.lastUpdatedWithPlan", { plan, time: lastUpdated() });
    if (label && !isGo()) return t("settings.usage.page.header.lastUpdatedWithAccount", { account: label, time: lastUpdated() });
    return t("settings.usage.page.header.lastUpdated", { time: lastUpdated() });
  };
  const notConfigured = () => (
    <>
      <Text class={WARNING_TITLE}>{t("settings.usage.page.state.providerNotConfiguredTitle")}</Text>
      <Text class={`${WARNING_DESCRIPTION} opacity-80`}>{t("settings.usage.page.state.providerNotConfiguredDescription")}</Text>
    </>
  );
  const remoteSetup = (claude: boolean) => (
    <>
      <Text class={WARNING_TITLE}>{t(claude ? "settings.usage.page.state.claudeSignedOutTitle" : "settings.usage.page.state.providerNotConfiguredTitle")}</Text>
      <OwnDirectionText class={WARNING_DESCRIPTION} text={t("settings.usage.page.state.setUpOnMachine", { machine: machineName() })} />
    </>
  );
  const hasModels = memo(() => models().length > 0);
  const groups = computed(() => [
    ...families().map((family) => ({ id: family.id, label: family.labelKey ? template(family.labelKey) : family.label, members: modelsByFamily().get(family.id) ?? [] })),
    { id: "other", label: t("settings.usage.page.section.otherModels"), members: modelsByFamily().get(null) ?? [] },
  ].filter(({ members }) => members.length > 0));
  const familySection = (id: string, group: () => ReturnType<typeof groups>[number]) => {
    const collapsed = () => collapsedFamilies().has(id);
    return (
      <View class="p-2">
        <Collapsible open={!collapsed()} onOpenChange={(open) => {
          const next = new Set(collapsedFamilies());
          if (open) next.delete(id);
          else next.add(id);
          collapsedFamilies.set(next);
        }}>
          <CollapsibleTrigger testID={part(props.testID, `family-${id}`)} class="group py-0.5">
            <View class="flex-row items-center gap-1.5">
              <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-normal text-foreground">{group().label}</Text>
              <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{`(${new NumberFormat().format(group().members.length)})`}</Text>
            </View>
            <Image class="size-4 tint-current text-muted-foreground transition-colors group-hover:text-foreground" src={icons[collapsed() ? "arrow-right-s" : "arrow-down-s"]} accessibilityElementsHidden />
          </CollapsibleTrigger>
          <CollapsibleContent class="mt-1">
            <Each of={group().members} key={({ name }) => name}>{(member) => {
              const { name } = member();
              const isShown = () => visibleModels().has(name);
              return (
                <View class={name === group().members[0]?.name ? undefined : DIVIDER}>
                  <UsageCard testID={part(props.testID, `model-${name}`)} title={member().entries[0][0]} subtitle={name} window={member().entries[0][1]} providerId={selected() ?? undefined} displayMode={props.display?.displayMode} resetDisplay={props.display?.resetDisplay} format={props.display?.format} showToggle toggleEnabled={isShown()} toggleDisabled={isShown() && visibleModels().size === 1} onToggle={() => toggleModel(name)} />
                </View>
              );
            }}</Each>
          </CollapsibleContent>
        </Collapsible>
      </View>
    );
  };
  const shown = memo(() => {
    if (machine() && unavailable()) return "unavailable";
    if (machine() && !online()) return "offline";
    return selected() ? "provider" : "empty";
  });
  const render = () => {
    const state = shown();
    if (state === "unavailable") {
      const target = machine();
      const reason = unavailable();
      return target && reason ? <SettingsMachineUnavailable area="usage" machine={target} name={machineName()} reason={reason} onRetry={() => props.onRetryMachine?.(target)} /> : null;
    }
    if (state === "offline") return null;
    if (state === "empty") return <View testID={props.testID} class="h-full items-center justify-center"><Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.usage.page.empty.selectProvider")}</Text></View>;
    return (
      <SettingsPageLayout testID={props.testID} title={t("settings.usage.page.header.providerUsage", { provider: providerName() })}
        titleLeading={<QuotaProviderLogo providerId={selected() ?? ""} class="size-5 shrink-0" />} description={description()} showSaveStatus>
        <SettingsSection settingsItem="usage.work-status-panel">
          <SettingsCheckboxRow testID={part(props.testID, "work-status")} checked={rowEnabled()} onChange={toggleRow}
            label={t("settings.usage.page.options.showInWorkStatus")} ariaLabel={t("settings.usage.page.options.showInWorkStatusAria")} info={t("settings.usage.page.options.showInWorkStatusTooltip")} />
        </SettingsSection>
        {!known() ? <Text class="pb-8 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{t("settings.usage.page.state.noData")}</Text> : null}
        {refreshError() ? (
          <View class="mb-8 rounded-lg bg-status-error-background px-4 py-3">
            <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-status-error">{t("settings.usage.page.state.refreshFailedTitle")}</Text>
            <OwnDirectionText class="mt-1 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error opacity-80" text={refreshError() ?? ""} />
          </View>
        ) : null}
        {known() && !configured() ? (
          machine() ? <View class={WARNING}>{remoteSetup(isClaude())}</View>
            : credentials() ? null
              : <View class={WARNING}>{isClaude() ? <ClaudeCodeSignIn onSignedIn={() => props.onClaudeSignedIn?.()} notConnected={notConfigured()} lookup={props.claudeLookup} /> : notConfigured()}</View>
        ) : null}
        {((provider) => provider && !machine() ? <QuotaCredentials providerId={provider} providerName={providerName()} runtimeFetch={props.runtimeFetch} /> : null)(credentials())}
        {hasWindows() ? (
          <SettingsSection testID={part(props.testID, "provider-windows")} settingsItem="usage.model-quotas"
            description={isGo() && account() ? <Text class="wrap-anywhere">{account()}</Text> : undefined}>
            <View>
              <Each of={windows()} key={([title]) => title}>{(entry) => (
                <View class={entry()[0] === windows()[0]?.[0] ? undefined : DIVIDER}>
                  <UsageCard testID={part(props.testID, `window-${entry()[0]}`)} title={entry()[0]} window={entry()[1]} providerId={selected() ?? undefined} displayMode={props.display?.displayMode} resetDisplay={props.display?.resetDisplay} format={props.display?.format} showGiftReset machine={machine()} />
                </View>
              )}</Each>
            </View>
          </SettingsSection>
        ) : null}
        {hasBudgets() ? (
          <ConsoleBudgetsSection
            testID={part(props.testID, "console-budgets")}
            consoleBudgets={usage()?.consoleBudgets ?? NO_BUDGETS}
            quotaDisplay={props.display}
            formatResetLabel={(resetsAt) => props.display?.format.resetLabel(resetsAt, null) ?? null}
            formatResetDuration={(resetsAt, now) => props.display?.format.resetDuration(resetsAt, now) ?? null}
          />
        ) : null}
        {hasModels() ? (
          <SettingsSection title={t("settings.usage.page.section.modelQuotas")} contentClass="space-y-3">
            <Each of={groups()} key={({ id }) => id}>{(group) => familySection(group().id, group)}</Each>
          </SettingsSection>
        ) : null}
        {configured() && usage() && !windows().length && !models().length && !usage()?.consoleBudgets ? (
          <View testID={part(props.testID, "no-quota-windows")} class="pb-8">
            <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{t("settings.usage.page.state.noQuotaWindowsTitle")}</Text>
            <Text class="mt-1 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.usage.page.state.noQuotaWindowsDescription")}</Text>
          </View>
        ) : null}
      </SettingsPageLayout>
    );
  };
  return <>{render()}</>;
}
