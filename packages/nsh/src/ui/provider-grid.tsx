import { computed, effect, Image, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";

import type { ProviderCardStatus } from "@/components/sections/providers/providerAuth";
import type { DisabledProviderList } from "@/components/sections/providers/providerPolicy";
import type { IntegrationCatalog } from "@/lib/opencode/integration-catalog";
import type { Model, Provider } from "@/lib/opencode/model";
import { rankByQuery } from "@/lib/search/fuzzySearch";

import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { icons } from "./icons";
import { SettingsInlineLink } from "./jev-access-note";
import { ProviderLogo } from "./provider-logo";
import { SETTINGS_CARD_GRID_CLASS, SettingsAddCard, SettingsCard, SettingsCardChip, SettingsCardPill, SettingsCardToolbar } from "./settings-cards";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsProjectSelector } from "./settings-project-selector";
import { SettingsProviderLogo } from "./settings-provider-logo";
import { SettingsSection } from "./settings-section";
import { Tooltip } from "./tooltip";

export type GridProvider = Provider & { models: Model[] };
export type BlockedProvider = { id: string; name: string; policy: { path?: string | null; resource: string; effect: string } };
export type ProviderGridDetails = {
  directory: string | null;
  runtimeKey: string;
  blocked: readonly BlockedProvider[];
  projectProviderIds: ReadonlySet<string>;
  statuses: ReadonlyMap<string, ProviderCardStatus | null>;
  restricted: boolean | null;
};

export interface ProviderGridProps {
  providers: readonly GridProvider[];
  catalog: IntegrationCatalog | null;
  directory: string | null;
  runtimeKey: string;
  reloadRevision: number;
  onSelect: (providerId: string) => void;
  onConnect: () => void;
  onOpenClassification: (() => void) | null;
  disabledProviders: DisabledProviderList;
  toggleLockReason?: string;
  requestedProviderId?: string;
  onEnableProvider?: (providerId: string) => void;
  details?: ProviderGridDetails;
  enterprise?: { locked: boolean; organization?: string | null; policyUnreadable?: boolean };
  machineLock?: string | null;
  classificationStatus?: "ready" | "off" | "not-set-up" | null;
  projectSelector?: Parameters<typeof SettingsProjectSelector>[0];
  compareProviderNames?: (left: string, right: string) => number;
  openPolicyDocs?: (url: string) => void;
  testID?: string;
}

const POLICY_DOCS = "https://opencode.ai/v2/docs/policies/";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const part = (root: string | undefined, name: string) => root ? `${root}-${name}` : undefined;

function PolicyNotice(props: { restricted: boolean | null; organization?: string | null; unreadable?: boolean; openDocs: () => void; testID?: string }) {
  const warning = () => props.restricted === false;
  return (
    <View testID={props.testID} class={cx("mb-4 flex-row items-start gap-2 rounded-lg p-3", warning() ? "bg-status-warning/10" : "bg-status-info-background/60")}>
      <Image src={icons[warning() ? "error-warning" : "information"]} class={cx("mt-0.5 size-4 shrink-0 tint-current", warning() ? "text-status-warning" : "text-status-info")} accessibilityElementsHidden />
      <View class="min-w-0 flex-1 gap-1.5">
        <Text class={cx(META, "font-medium text-foreground")}>{t("settings.providers.enterpriseTitle")}</Text>
        {props.organization ? <Text class={cx(META, "text-foreground")}>{t("settings.providers.enterpriseManagedBy", { organization: props.organization })}</Text> : null}
        {props.unreadable ? <Text class={cx(META, "text-foreground")}>{t("settings.providers.enterprisePolicyUnreadable")}</Text> : null}
        <Text class={cx(META, "text-muted-foreground")}>{t("settings.providers.enterpriseMode")}</Text>
        {warning() ? (
          <View class="flex-row flex-wrap items-center gap-x-1">
            <Text class={cx(META, "text-foreground")}>{t("settings.providers.enterprisePolicyMissing")}</Text>
            <SettingsInlineLink onClick={props.openDocs} textClass="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{t("settings.providers.enterprisePolicyLink")}</SettingsInlineLink>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const STATUS_KEY = {
  reauthNeeded: "settings.providers.card.status.reauthNeeded",
  connected: "settings.providers.card.status.connected",
  noModels: "settings.providers.card.status.noModels",
  environment: "settings.providers.card.status.environment",
  signInNeeded: "settings.providers.card.status.signInNeeded",
} as const;

function StatusPill(props: { status: ProviderCardStatus }) {
  const tone = () => {
    const { kind } = props.status;
    if (kind === "signInNeeded" || kind === "reauthNeeded" || kind === "noModels") return "warning";
    return kind === "environment" ? "neutral" : "success";
  };
  return (
    <SettingsCardPill tone={tone()}>
      {props.status.kind === "accounts" ? t("settings.providers.card.status.accounts", { count: props.status.count }) : t(STATUS_KEY[props.status.kind])}
    </SettingsCardPill>
  );
}

function ClassificationCard(props: { status: NonNullable<ProviderGridProps["classificationStatus"]>; open: () => void; testID?: string }) {
  return (
    <SettingsCard
      testID={props.testID}
      icon={<ProviderLogo providerId="typesafe" class="size-5" />}
      title={t("settings.classification.page.title")}
      subtitle="jev"
      badges={(
        <SettingsCardPill tone={props.status === "ready" ? "success" : props.status === "off" ? "neutral" : "warning"}>
          {t(props.status === "ready" ? "settings.classification.card.ready" : props.status === "off" ? "settings.classification.card.off" : "settings.classification.card.notSetUp")}
        </SettingsCardPill>
      )}
      footer={<Text class="min-w-0 truncate">{t("settings.classification.card.usedFor")}</Text>}
      onOpen={props.open}
    />
  );
}

function DisabledRow(props: { providerId: string; requested: boolean; lock?: string; enable: () => void; testID?: string }) {
  const ref = signal<ViewRef | null>(null);
  effect(() => {
    if (props.requested) ref()?.reveal({ vertical: "center" });
  });
  return (
    <View testID={props.testID} ref={ref.set} class="flex-row items-center gap-2 py-1">
      <SettingsProviderLogo providerId={props.providerId} class="size-4 shrink-0 opacity-60" />
      <Text class={cx(LABEL, "min-w-0 flex-1 truncate text-muted-foreground")}>{props.providerId}</Text>
      <Tooltip disabled={!props.lock} content={<Text>{props.lock}</Text>}>
        <Button
          testID={part(props.testID, "enable")}
          size="xs"
          variant="outline"
          class="font-normal"
          disabled={!!props.lock}
          label={t("settings.providers.disabled.enable")}
          onPress={props.enable}
        />
      </Tooltip>
    </View>
  );
}

export function ProviderGrid(props: ProviderGridProps) {
  const query = signal("");
  const details = () => props.details?.directory === props.directory && props.details?.runtimeKey === props.runtimeKey ? props.details : undefined;
  const locked = () => props.enterprise?.locked === true || props.disabledProviders.enterpriseMode === true;
  const alphabetical = computed(() => [...props.providers].sort((left, right) => {
    const a = left.name || left.id;
    const b = right.name || right.id;
    if (props.compareProviderNames) return props.compareProviderNames(a, b);
    const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    const aa = fold(a);
    const bb = fold(b);
    return aa < bb ? -1 : aa > bb ? 1 : 0;
  }));
  const blocked = () => details()?.blocked ?? [];
  const filtered = computed(() => rankByQuery(alphabetical(), query(), (provider) => [provider.name || provider.id, provider.id]));
  const filteredBlocked = computed(() => rankByQuery(blocked(), query(), (provider) => [provider.name, provider.id]));
  const hasProviders = () => props.providers.length > 0 || blocked().length > 0;
  const hasQuery = () => query().trim().length > 0;
  const openDocs = () => {
    if (props.openPolicyDocs) props.openPolicyDocs(POLICY_DOCS);
    else void openUrl(POLICY_DOCS).catch(() => undefined);
  };
  return (
    <SettingsPageLayout testID={props.testID} title={t("settings.page.providers.title")} namedBySidebar>
      {locked() ? <PolicyNotice testID={part(props.testID, "enterprise")} restricted={details()?.restricted ?? null} organization={props.enterprise?.organization} unreadable={props.enterprise?.policyUnreadable} openDocs={openDocs} /> : null}
      {props.machineLock ? <Text class={cx(META, "text-muted-foreground")}>{`${props.machineLock}: ${t("settings.providers.enterpriseMode")}`}</Text> : null}
      <SettingsCardToolbar
        search={hasProviders() ? { value: query(), onChange: query.set, placeholder: t("settings.providers.grid.searchPlaceholder"), testID: part(props.testID, "search") } : null}
        actions={<SettingsProjectSelector {...props.projectSelector} className="min-w-0 w-56" />}
      />
      {!hasProviders() || (filtered().length === 0 && filteredBlocked().length === 0) ? (
        <Text testID={part(props.testID, "empty")} class={cx(META, "py-6 text-muted-foreground")}>
          {!hasProviders() ? t("settings.providers.grid.empty") : t("settings.providers.grid.noMatches", { query: query().trim() })}
        </Text>
      ) : null}
      {filteredBlocked().length > 0 ? (
        <SettingsSection title={t("settings.providers.blocked.title")} class="pt-8 pb-6" contentClass="gap-3">
          <View role="list" class="gap-3">
            {filteredBlocked().map(({ id, name, policy }) => (
              <View testID={part(props.testID, `blocked-${id}`)} web={{ element: "li" }} class="gap-1">
                <View class="flex-row flex-wrap items-center gap-x-2">
                  <Text class={cx(LABEL, "font-medium text-foreground")}>{name}</Text>
                  {name !== id ? <Text style={{ direction: "ltr" }} class={cx(META, "font-mono text-muted-foreground")}>{id}</Text> : null}
                </View>
                <Text class={cx(META, "text-muted-foreground")}>{policy.path || t("settings.providers.blocked.sourceUnavailable")}</Text>
                <Text style={{ direction: "ltr" }} class={cx(META, "font-mono text-muted-foreground")}>{`provider.use ${JSON.stringify(policy.resource)} → ${policy.effect}`}</Text>
              </View>
            ))}
          </View>
          <SettingsInlineLink onClick={openDocs} textClass="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{t("settings.providers.blocked.docs")}</SettingsInlineLink>
        </SettingsSection>
      ) : null}
      <View
        testID={part(props.testID, "cards")}
        class={SETTINGS_CARD_GRID_CLASS}
      >
        {!hasQuery() && !locked() && !props.machineLock ? (
          <SettingsAddCard testID={part(props.testID, "connect")} label={t("settings.providers.grid.connect")} hint={t("settings.providers.grid.connectHint")} onClick={props.onConnect} />
        ) : null}
        {!hasQuery() && props.onOpenClassification && props.classificationStatus ? (
          <ClassificationCard testID={part(props.testID, "classification")} status={props.classificationStatus} open={props.onOpenClassification} />
        ) : null}
        {filtered().map((provider) => {
          const status = () => props.catalog ? details()?.statuses.get(provider.id) : null;
          const billing = provider.id === "opencode" ? "settings.providers.card.billing.payPerUse" : provider.id === "opencode-go" ? "settings.providers.card.billing.subscription" : null;
          return (
            <SettingsCard
              testID={part(props.testID, `provider-${provider.id}`)}
              icon={<SettingsProviderLogo providerId={provider.id} class="size-5" />}
              title={provider.name || provider.id}
              description={billing ? t(billing) : undefined}
              badges={(() => { const value = status(); return value ? <StatusPill status={value} /> : null; })()}
              footer={(
                <>
                  <View class="flex-row items-center gap-1" accessibilityLabel={t("settings.providers.card.models", { count: provider.models.length })}>
                    <Image src={icons.stack} class="size-3.5 tint-current opacity-70" accessibilityElementsHidden />
                    <Text>{String(provider.models.length)}</Text>
                  </View>
                  {details()?.projectProviderIds.has(provider.id) ? <SettingsCardChip>{t("settings.providers.card.source.project")}</SettingsCardChip> : null}
                </>
              )}
              onOpen={() => props.onSelect(provider.id)}
            />
          );
        })}
      </View>
      {props.disabledProviders.ids.length && props.onEnableProvider ? (
        <SettingsSection title={t("settings.providers.disabled.title")} info={t("settings.providers.disabled.info")} class={filteredBlocked().length ? undefined : "pt-8"}>
          <View class="gap-1">
            {props.disabledProviders.ids.map((providerId) => (
              <DisabledRow testID={part(props.testID, `disabled-${providerId}`)} providerId={providerId} lock={props.toggleLockReason} requested={providerId === props.requestedProviderId} enable={() => props.onEnableProvider?.(providerId)} />
            ))}
          </View>
          {props.toggleLockReason ? <Text class={cx(META, "text-muted-foreground")}>{props.toggleLockReason}</Text> : null}
        </SettingsSection>
      ) : null}
    </SettingsPageLayout>
  );
}
