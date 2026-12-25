import { effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { placeLimitResets } from "@/components/chat/work-status/limitResetPlacement";
import { pickUsageHeadline } from "@/components/chat/work-status/usageHeadline";
import { usageValueTone } from "@/components/chat/work-status/usageValueTone";
import type { UsageLimitRow, UsageProviderGroup } from "@/components/usage/usageGroups";
import type { LimitResetList, QuotaAccountUsage } from "@/lib/quota/fetchQuota";
import type {
  compactQuotaValueLabel,
  formatQuotaResetLabel,
  formatQuotaResetRelative,
  formatQuotaResetShort,
  formatQuotaWindowValueLabel,
} from "@/lib/quota/utils";
import type { usageRows } from "@/components/usage/usageGroups";
import type { QuotaMachine } from "@/stores/useQuotaStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import type { QuotaProviderId, UsageLimitReset } from "@/types";

import { select } from "../state/bind";
import { t, translate } from "../lib/i18n";
import { dateToLocaleString } from "../lib/i18n/intl";
import { currentIntlLocale } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { QuotaProviderLogo } from "./quota-provider-logo";
import { Tooltip } from "./tooltip";
import { UsageGiftResetButton } from "./usage-gift-reset-button";
import { UsageLimitResetButton } from "./usage-limit-reset-button";
import { rem } from "./root-size";
import { PRESS_HEIGHT, PressOverhang, useSmallTouchScreen } from "./work-status-press-area";
import { useReportWorkStatusPresence } from "./work-status-presence";
import { WorkStatusCollapsibleSection, WorkStatusRow, WorkStatusValue } from "./work-status-primitives";
import { WorkStatusTouch } from "./work-status-touch";

type DisplayMode = "usage" | "remaining";

export type QuotaFormat = {
  compactQuotaValueLabel: typeof compactQuotaValueLabel;
  formatQuotaWindowValueLabel: typeof formatQuotaWindowValueLabel;
  formatQuotaResetShort: typeof formatQuotaResetShort;
  formatQuotaResetRelative: typeof formatQuotaResetRelative;
  formatQuotaResetLabel: typeof formatQuotaResetLabel;
  isExtensionQuotaProviderId: (providerId: string) => boolean;
  usageRows: typeof usageRows;
};

export type WorkStatusUsage = {
  machine: QuotaMachine;
  groups: UsageProviderGroup[];
  displayMode: DisplayMode;
  resetDisplay: "relative" | "absolute";
  selectedModels: Record<string, readonly string[]>;
  isLoading: boolean;
  loadedRuntimeKey: string | null;
  stale: boolean;
  dropdownProviderIds: QuotaProviderId[];
  fetchQuotas: (providerIds: QuotaProviderId[]) => void;
  isVSCode: boolean;
  hasSeveralReadableAccounts: boolean;
  accounts: { status: "loading" | "ready" | "error"; accounts: QuotaAccountUsage[] | null } | null;
  refreshAccounts: () => void;
  limitResets: { lists: Partial<Record<string, LimitResetList>>; refresh: (providerId?: QuotaProviderId) => Promise<void> };
  quotaProviders: readonly { id: QuotaProviderId; name: string }[];
  enterpriseLocked: boolean;
  openProviderAccounts: (integrationId: string | undefined) => void;
  quotaAutoRefresh?: (enabled: boolean) => void;
  format: QuotaFormat;
};

export type WorkStatusUsageSectionProps = {
  visible?: boolean;
  directory: string | null;
  usage?: WorkStatusUsage;
  testID?: string;
};

const accountSourceNames = new Map([
  ["claude-code", "Claude Code"],
  ["claude-env", "CLAUDE_CODE_OAUTH_TOKEN"],
  ["codex-cli", "Codex CLI"],
]);

const READING_MAX_AGE_MS = 3 * 60 * 1000;
const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);
const Spacer = () => <View class="size-[0.8125rem] shrink-0" accessibilityElementsHidden />;

function UsageProviderFold(props: {
  providerId: QuotaProviderId;
  label: JSX.Element;
  tooltip?: JSX.Element | string;
  foldable: boolean;
  class?: string;
  testID?: string;
  children?: JSX.Element;
}) {
  const sectionId = `usage:provider:${props.providerId}`;
  const expanded = select(useUIStore, (state) => state.workStatusExpandedSections[sectionId] ?? true);
  const touch = WorkStatusTouch();
  const smallTouch = useSmallTouchScreen();
  const toggle = () => useUIStore.getState().setWorkStatusSectionExpanded(sectionId, !expanded());
  return (
    <>
      <WorkStatusRow
        testID={props.testID}
        class={props.class}
        leading={<QuotaProviderLogo providerId={props.providerId} class="size-[0.8125rem] shrink-0 text-muted-foreground" tint />}
        label={props.label}
        tooltip={props.tooltip}
        onClick={props.foldable ? toggle : undefined}
        expanded={props.foldable ? expanded() : undefined}
        value={props.foldable ? <Icon name={expanded() ? "arrow-down-s" : "arrow-right-s"} class={cx(touch ? "size-3.5" : "size-[0.8125rem]", "text-muted-foreground rtl:-scale-x-100")} /> : undefined}
      />
      {props.foldable && expanded() ? (
        <View>
          {props.children}
          {!touch && smallTouch() ? <PressOverhang class="top-0" height={PRESS_HEIGHT - rem(1.625)} onPress={toggle} /> : null}
        </View>
      ) : null}
    </>
  );
}

function UsageRows(props: {
  usage: WorkStatusUsage;
  providerId: QuotaProviderId;
  rows: UsageLimitRow[];
  giftResetMachine?: QuotaMachine;
  actions?: (row: UsageLimitRow) => JSX.Element[] | undefined;
}) {
  const format = props.usage.format;
  const timeFormatPreference = select(useUIStore, (state) => state.timeFormatPreference);
  return (
    <>
      {props.rows.map((row) => {
        const displayMode = props.usage.displayMode;
        const displayPercent = displayMode === "remaining" ? row.window.remainingPercent : row.window.usedPercent;
        const metricLabel = format.formatQuotaWindowValueLabel(row.window, displayPercent, translate, displayMode);
        const shownMetric = format.compactQuotaValueLabel(metricLabel);
        const resetFallback = row.window.resetAfterFormatted ?? row.window.resetAtFormatted;
        const resetAt = row.window.resetAt;
        const resetLabel = (props.usage.resetDisplay === "relative" ? format.formatQuotaResetRelative(resetAt, { now: Date.now() }) : null)
          ?? format.formatQuotaResetShort(resetAt, resetFallback, timeFormatPreference(), { providerId: props.providerId });
        const resetFull = format.formatQuotaResetLabel(resetAt, resetFallback, timeFormatPreference(), props.providerId);
        const rowLabel = row.subtitle ? `${row.subtitle} · ${row.label}` : row.label;
        const tooltipLines = [
          shownMetric !== metricLabel ? `${rowLabel}: ${metricLabel}` : null,
          resetFull && resetFull !== resetLabel ? resetFull : null,
        ].filter((line): line is string => line !== null);
        const rowActions = props.actions?.(row);
        return (
          <WorkStatusRow
            testID={`usage-row-${props.providerId}-${row.key}`}
            leading={<Spacer />}
            muted
            label={(
              <View class="min-w-0 flex-row items-baseline gap-1.5">
                <Text class="truncate">{rowLabel}</Text>
                {resetLabel ? <Text class="shrink-0 text-[0.6875rem] text-muted-foreground">{resetLabel}</Text> : null}
              </View>
            )}
            tooltip={tooltipLines.length > 0 ? <View class="flex-col gap-0.5">{tooltipLines.map((line) => <Text>{line}</Text>)}</View> : undefined}
            value={metricLabel === "-" && !rowActions ? undefined : (
              <View class="flex-row items-center gap-1">
                {rowActions}
                {props.giftResetMachine !== undefined ? <UsageGiftResetButton window={row.window} providerId={props.providerId} machine={props.giftResetMachine} /> : null}
                {metricLabel === "-" ? null : <WorkStatusValue tone={usageValueTone(row.window)}>{shownMetric}</WorkStatusValue>}
              </View>
            )}
          />
        );
      })}
    </>
  );
}

function CompactProviderGroup(props: { usage: WorkStatusUsage; group: UsageProviderGroup; class?: string; testID?: string }) {
  const group = props.group;
  const resetList = props.usage.limitResets.lists[group.providerId];
  const resets = resetList?.limitResets ?? [];
  const placement = placeLimitResets(group.rows, resets);
  const hasRows = group.rows.length > 0 || placement.unplaced.length > 0;
  const status = hasRows ? null : group.status;
  const source = group.accountSource ? accountSourceNames.get(group.accountSource) ?? null : null;
  const detail = group.accountLabel ?? source;
  const sourceHint = source ? (group.accountLabel ? t("chat.workStatus.usageSource.readFrom", { source }) : t("chat.workStatus.usageSource.unknownAccount", { source })) : null;
  const resetButton = (reset: UsageLimitReset) => (
    <UsageLimitResetButton
      provider={group}
      reset={reset}
      account={resetList?.account ?? ""}
      machine={props.usage.machine}
      onSettled={() => props.usage.limitResets.refresh(group.providerId)}
    />
  );
  const tooltip = status ?? (sourceHint ? (
    <View class="flex-col">
      {group.accountLabel ? <Text>{group.accountLabel}</Text> : null}
      <Text>{sourceHint}</Text>
    </View>
  ) : group.accountLabel || (props.usage.format.isExtensionQuotaProviderId(group.providerId) ? group.providerName : undefined));
  return (
    <UsageProviderFold
      testID={props.testID}
      providerId={group.providerId}
      class={props.class}
      foldable={hasRows}
      tooltip={tooltip ?? undefined}
      label={status ? (
        <View class="min-w-0 flex-row items-center gap-2">
          <Text class="min-w-0 truncate text-foreground">{group.providerName}</Text>
          <Text class="ms-auto shrink-0 truncate">{status}</Text>
        </View>
      ) : (
        <View class="min-w-0 flex-row items-center gap-2">
          <Text class="min-w-0 truncate text-foreground">{group.providerName}</Text>
          {detail ? <Text class="min-w-0 shrink-[9999] truncate">{detail}</Text> : null}
        </View>
      )}
    >
      <UsageRows
        usage={props.usage}
        providerId={group.providerId}
        rows={group.rows}
        giftResetMachine={props.usage.machine}
        actions={(row) => placement.byRow.get(row.key)?.map(resetButton)}
      />
      {placement.unplaced.length > 0 ? (
        <WorkStatusRow
          leading={<Spacer />}
          muted
          label={<Text>{t("chat.workStatus.usage.limitReset.general")}</Text>}
          value={<View class="flex-row items-center">{placement.unplaced.map(resetButton)}</View>}
        />
      ) : null}
    </UsageProviderFold>
  );
}

function ProviderAccounts(props: { usage: WorkStatusUsage; providerId: QuotaProviderId; providerName: string; accounts: QuotaAccountUsage[]; failed: boolean }) {
  const reconnectLabel = props.usage.enterpriseLocked ? t("settings.providers.accounts.title") : t("chat.workStatus.usageAccounts.reconnect");
  const now = Date.now();
  return (
    <>
      {props.accounts.map(({ id, integrationId, label, status, reading, retryAt }) => {
        const rows = props.usage.format.usageRows(props.providerId, reading?.usage, props.usage.selectedModels[props.providerId] ?? []);
        const stale = reading !== null && (status !== "fresh" || props.failed || now - reading.fetchedAt >= READING_MAX_AGE_MS);
        const message = status === "expired" ? t("chat.workStatus.usageAccounts.expired")
          : status === "missing" ? t("chat.workStatus.usageAccounts.missing")
            : status === "transient" ? t("chat.workStatus.usageAccounts.refreshError")
              : status === "cooldown" ? t("chat.workStatus.usageAccounts.rateLimited")
                : rows.length === 0 ? t("header.services.noRateLimitsReported") : null;
        const sampledAt = reading ? dateToLocaleString(new Date(reading.fetchedAt), currentIntlLocale()) : null;
        const cooldownHint = retryAt === undefined ? message
          : Date.now() >= retryAt ? t("chat.workStatus.usageAccounts.rateLimited")
            : t("chat.workStatus.usageAccounts.cooldown", { time: dateToLocaleString(new Date(retryAt), currentIntlLocale()) });
        const freshnessReason = status === "expired" ? message
          : status === "cooldown" ? cooldownHint
            : props.failed || status === "transient" ? t("chat.workStatus.usageAccounts.refreshError") : null;
        return (
          <>
            <WorkStatusRow
              testID={`usage-account-${id}`}
              leading={<Spacer />}
              label={(
                <View class="min-w-0 flex-row items-center gap-1.5">
                  <Text class="truncate text-foreground">{label}</Text>
                  {reading?.planLabel ? (
                    <>
                      <Text accessibilityElementsHidden>·</Text>
                      <Text class="max-w-[40%] shrink-0 truncate text-muted-foreground">{reading.planLabel}</Text>
                    </>
                  ) : null}
                </View>
              )}
              value={stale ? <WorkStatusValue tone="warning">{t("chat.workStatus.usageAccounts.stale")}</WorkStatusValue> : undefined}
              tooltip={sampledAt || freshnessReason ? (
                <View class="flex-col gap-0.5">
                  {sampledAt ? <Text>{t("chat.workStatus.usageAccounts.sampledAt", { time: sampledAt })}</Text> : null}
                  {freshnessReason ? <Text>{freshnessReason}</Text> : null}
                </View>
              ) : undefined}
            />
            {message ? (
              <WorkStatusRow
                testID={`usage-account-${id}-message`}
                leading={<Spacer />}
                label={status === "expired" ? (
                  <Text>
                    {`${message} `}
                    <Text class="underline">{reconnectLabel}</Text>
                  </Text>
                ) : <Text>{message}</Text>}
                onClick={status === "expired" ? () => props.usage.openProviderAccounts(integrationId) : undefined}
                ariaLabel={status === "expired" ? `${message} ${reconnectLabel} · ${props.providerName} · ${label}` : undefined}
                tooltip={status === "expired" || freshnessReason ? undefined : message}
                muted
              />
            ) : null}
            <UsageRows usage={props.usage} providerId={props.providerId} rows={rows} />
          </>
        );
      })}
    </>
  );
}

function offersAccounts(usage: WorkStatusUsage): boolean {
  return !usage.isVSCode && usage.machine === null && usage.hasSeveralReadableAccounts
    && usage.dropdownProviderIds.some((id) => !usage.format.isExtensionQuotaProviderId(id));
}

export function WorkStatusUsageSection(props: WorkStatusUsageSectionProps) {
  const accountMode = signal(false);
  const visible = () => props.visible !== false;
  const usageExpanded = select(useUIStore, (state) => state.workStatusExpandedSections.usage);
  const currentProviderId = select(useConfigStore, (state) => state.currentProviderId);

  effect(() => {
    const usage = props.usage;
    if (!usage) return;
    usage.quotaAutoRefresh?.(visible() && (usage.groups.length > 0 || usage.loadedRuntimeKey === null));
  });

  useReportWorkStatusPresence(() => "usage", () => {
    const usage = props.usage;
    if (!usage) return false;
    return usage.groups.length > 0 || (offersAccounts(usage) && (accountMode() || usage.loadedRuntimeKey !== null));
  });

  return () => {
    const usage = props.usage;
    if (!usage) return null;
    const groups = usage.groups;
    const hasAccountMode = offersAccounts(usage);
    const showAccounts = hasAccountMode && accountMode();
    const canOpenParkedAccounts = hasAccountMode && usage.loadedRuntimeKey !== null;
    const snapshot = usage.accounts;
    const refreshing = showAccounts ? snapshot?.status === "loading" || usage.isLoading : usage.isLoading;
    const toggleAccounts = () => {
      accountMode.set(!showAccounts);
      if (!showAccounts) useUIStore.getState().setWorkStatusSectionExpanded("usage", true);
    };

    if (!showAccounts && groups.length === 0) {
      return canOpenParkedAccounts ? (
        <Button testID={sub(props.testID, "accounts")} variant="ghost" size="xs" class="text-muted-foreground" onPress={toggleAccounts}>
          <Icon name="group" class="size-[0.8125rem]" />
          <Text>{t("chat.workStatus.usageAccounts.toggle")}</Text>
        </Button>
      ) : null;
    }

    const modeLabel = usage.displayMode === "remaining" ? t("header.services.remaining") : t("header.services.used");
    const headline = showAccounts ? null : pickUsageHeadline(groups, currentProviderId());
    const headlineMetric = headline
      ? usage.format.formatQuotaWindowValueLabel(
        headline.row.window,
        usage.displayMode === "remaining" ? headline.row.window.remainingPercent : headline.row.window.usedPercent,
        translate,
        usage.displayMode,
      )
      : null;
    const compactGroup = (group: UsageProviderGroup, index: number) => (
      <CompactProviderGroup testID={sub(props.testID, `provider-${group.providerId}`)} usage={usage} group={group} class={index > 0 ? "mt-2" : undefined} />
    );
    const tone = headline ? usageValueTone(headline.row.window) : "default";

    const accountView = () => {
      const readable = (snapshot?.accounts ?? []).filter(({ status }) => status !== "unsupported");
      const groupById = new Map(groups.map((group) => [group.providerId, group]));
      const shown = usage.quotaProviders.filter(({ id }) => groupById.has(id) || readable.some(({ providerId }) => providerId === id));
      return shown.map((provider, index) => {
        const own = readable.filter(({ providerId }) => providerId === provider.id);
        const group = groupById.get(provider.id);
        if (own.length === 0 && group) return compactGroup(group, index);
        return (
          <UsageProviderFold
            testID={sub(props.testID, `provider-${provider.id}`)}
            providerId={provider.id}
            class={index > 0 ? "mt-2" : undefined}
            foldable
            label={<Text class="min-w-0 truncate text-foreground">{provider.name}</Text>}
          >
            <ProviderAccounts usage={usage} providerId={provider.id} providerName={provider.name} accounts={own} failed={snapshot?.status === "error"} />
          </UsageProviderFold>
        );
      });
    };

    return (
      <WorkStatusCollapsibleSection
        testID={props.testID}
        id="usage"
        title={t("chat.workStatus.section.usage")}
        icon="timer"
        summary={(
          <View class="min-w-0 flex-row items-center justify-end gap-1.5">
            {usage.stale ? <Text>{t("header.services.lastKnown")}</Text> : headline && headlineMetric && headlineMetric !== "-" ? (
              <>
                <Text class="min-w-0 shrink-[9999] truncate">{headline.row.label}</Text>
                <WorkStatusValue tone={tone === "muted" ? "default" : tone}>{usage.format.compactQuotaValueLabel(headlineMetric)}</WorkStatusValue>
              </>
            ) : <Text>{modeLabel}</Text>}
          </View>
        )}
        titleAction={(
          <>
            {hasAccountMode ? (
              <Tooltip content={<Text>{t("chat.workStatus.usageAccounts.toggle")}</Text>} side="top" sideOffset={6}>
                <Button
                  testID={sub(props.testID, "accounts-toggle")}
                  size="icon"
                  variant="ghost"
                  class="size-6 shrink-0 text-muted-foreground aria-pressed:text-primary-text"
                  accessibilityLabel={t("chat.workStatus.usageAccounts.toggle")}
                  pressed={showAccounts}
                  onPress={toggleAccounts}
                >
                  <Icon name="group" class="size-[0.8125rem]" />
                </Button>
              </Tooltip>
            ) : null}
            <Tooltip content={<Text>{t("settings.usage.sidebar.actions.refreshTitle")}</Text>} side="top" sideOffset={6}>
              <Button
                testID={sub(props.testID, "refresh")}
                size="icon"
                variant="ghost"
                class="size-6 shrink-0 text-muted-foreground"
                accessibilityLabel={t("settings.usage.sidebar.actions.refreshAria")}
                disabled={refreshing || (showAccounts && !usageExpanded())}
                onPress={() => {
                  if (showAccounts) usage.refreshAccounts();
                  usage.fetchQuotas(usage.dropdownProviderIds);
                  if (usageExpanded()) void usage.limitResets.refresh();
                }}
              >
                <Icon name="refresh" class={cx("size-[0.8125rem]", refreshing && "animate-spin")} />
              </Button>
            </Tooltip>
          </>
        )}
      >
        {showAccounts && snapshot?.status === "error" ? <WorkStatusRow muted label={<Text>{t("chat.workStatus.usageAccounts.refreshError")}</Text>} /> : null}
        {showAccounts ? accountView() : groups.map(compactGroup)}
      </WorkStatusCollapsibleSection>
    );
  };
}
