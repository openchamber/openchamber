import { computed, effect, signal, Text, untracked, View } from "nsh";

import type * as ProviderSettings from "@/components/sections/openchamber/sourceControlProviderSettings";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { SourceControlIdentity } from "@/lib/api/types";
import { getRuntimeKey } from "@/lib/runtime-switch";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlAuthStatus } from "@/lib/source-control/types";

import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { useConfirmDialog } from "./confirm-dialog";
import { GitHubComAccountSection } from "./git-hub-com-account-section";
import { Input } from "./input/input";
import { IntegrationCatalogCard } from "./integration-catalog-card";
import { ProviderIcon } from "./provider-icon";
import { ProviderInstanceAccounts } from "./provider-instance-accounts";
import type { ProviderInstanceAccountsProps } from "./provider-instance-accounts";
import { SETTINGS_CONTROL_CLUSTER_CLASS, SettingsControlGroup, SettingsFieldRow } from "./settings-section";
import { instanceSettings } from "./source-control-instance-settings";

type SourceControl = NonNullable<ReturnType<typeof getRegisteredRuntimeAPIs>>["sourceControl"];
type AuthEntry = { status: SourceControlAuthStatus | null; isLoading: boolean; hasChecked: boolean };

export type SourceControlProviderCardProps = {
  descriptor: SourceControlProviderDescriptor;
  identities?: readonly SourceControlIdentity[];
  authEntryOf?: (identity: SourceControlIdentity) => AuthEntry | undefined;
  refreshInstances?: ProviderInstanceAccountsProps["refreshInstances"];
  refreshStatus?: ProviderInstanceAccountsProps["refreshStatus"];
  setStatus?: ProviderInstanceAccountsProps["setStatus"];
  identitiesError?: ProviderInstanceAccountsProps["identitiesError"];
  providerLabel?: ProviderInstanceAccountsProps["providerLabel"];
  sourceControlProviderSettings?: Pick<
    typeof ProviderSettings,
    | "providerSettingsCopy"
    | "hasUnknownSettingsField"
    | "needsInsecureHttpConfirmation"
    | "normalizeInstanceInput"
    | "asksForUsername"
    | "tokenCreationUrl"
  >;
  testID?: string;
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

type CardSettings = NonNullable<SourceControlProviderCardProps["sourceControlProviderSettings"]>;

export function SourceControlProviderCard(props: SourceControlProviderCardProps) {
  const sourceControl = getRegisteredRuntimeAPIs()?.sourceControl;
  const settings = computed(() => props.sourceControlProviderSettings);

  effect(() => {
    const refresh = props.refreshInstances;
    if (sourceControl && refresh) untracked(() => void refresh(sourceControl));
  });

  return () => {
    const module = settings();
    return sourceControl && module ? <ProviderCard {...props} sourceControl={sourceControl} settings={module} /> : null;
  };
}

function ProviderCard(props: SourceControlProviderCardProps & { sourceControl: SourceControl; settings: CardSettings }) {
  const id = untracked(() => props.testID);
  const insecureHttpConfirm = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, part(id, "confirm"));
  const open = signal(false);
  const pendingIdentity = signal<SourceControlIdentity | null>(null);
  const instanceInput = signal("");
  const isAddingInstance = signal(false);
  const instanceFailed = signal(false);

  const descriptor = computed(() => props.descriptor);
  const copy = computed(() => props.settings.providerSettingsCopy(descriptor()));
  const accountSettings = computed(() => instanceSettings(props.settings, descriptor()));
  const provider = () => descriptor().label;
  const legacyInstance = computed(() => {
    const flow = descriptor().instances.legacyFlow;
    return flow?.kind === "github-com-device" ? flow.instance : null;
  });
  const defaultInstance = computed(() => {
    const instance = descriptor().instances.defaultInstance;
    return instance && instance !== legacyInstance() ? instance : null;
  });
  const defaultIdentity = computed<SourceControlIdentity | null>(() => {
    const instance = defaultInstance();
    return instance ? { provider: descriptor().id, instance } : null;
  });
  const providerIdentities = computed(() => (props.identities ?? []).filter((item) => item.provider === descriptor().id));
  const instanceIdentities = computed(() => {
    const listed = providerIdentities().filter((item) => item.instance !== legacyInstance());
    const pending = pendingIdentity();
    if (pending && !listed.some((item) => item.instance === pending.instance)) listed.push(pending);
    const fallback = defaultIdentity();
    if (listed.length === 0 && fallback) listed.push(fallback);
    return listed;
  });
  const canAddInstance = () =>
    descriptor().settings.fields.some((field) => field.kind === "instance-url")
    && (descriptor().instances.multiple || instanceIdentities().length === 0);

  const entries = computed(() => {
    const legacy = legacyInstance();
    const known = providerIdentities();
    const listed = legacy && !known.some((item) => item.instance === legacy) ? [...known, { provider: descriptor().id, instance: legacy }] : known;
    return listed.map((identity) => props.authEntryOf?.(identity));
  });
  const validAccounts = () => entries()
    .flatMap((entry) => (entry?.status?.status === "connected" ? entry.status.accounts : []))
    .filter((account) => account.status === "valid");
  const connected = () => validAccounts().length > 0;
  const statusLabel = () => {
    const accounts = validAccounts();
    const account = accounts.find((candidate) => candidate.current) ?? accounts[0];
    if (account) {
      return accounts.length > 1
        ? t("settings.sourceControl.accounts.connectedCount", { count: accounts.length })
        : account.user.username.trim() || translate(copy().connected);
    }
    return entries().some((entry) => entry?.isLoading && !entry.hasChecked) ? t("common.loading") : translate(copy().notConnected);
  };

  const closeInstanceForm = () => {
    instanceInput.set("");
    isAddingInstance.set(false);
    instanceFailed.set(false);
  };
  const applyInstance = async () => {
    const target = descriptor();
    const instance = props.settings.normalizeInstanceInput(target, instanceInput());
    if (!instance) {
      instanceFailed.set(true);
      return;
    }
    const insecureHttp = props.settings.needsInsecureHttpConfirmation(instance);
    if (
      insecureHttp &&
      !(await insecureHttpConfirm.confirm({
        title: t("settings.sourceControl.instance.insecureHttp.title"),
        message: t("settings.sourceControl.instance.insecureHttp.message", { origin: instance, provider: target.label }),
        action: t("settings.sourceControl.instance.insecureHttp.action"),
        destructive: true,
      }))
    )
      return;
    pendingIdentity.set(insecureHttp ? { provider: target.id, instance, insecureHttpConfirmed: true } : { provider: target.id, instance });
    closeInstanceForm();
  };

  const instanceSetup = () => (
    <>
      <If when={props.settings.hasUnknownSettingsField(descriptor())}>
        <Text testID={part(id, "update-app")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
          {translate(copy().updateApp, { provider: provider() })}
        </Text>
      </If>
      <If when={!props.settings.hasUnknownSettingsField(descriptor()) && instanceIdentities().length > 0}>
        <View class="flex-col">
          <Each of={instanceIdentities()} key={(item) => `${getRuntimeKey()}:${item.instance}`}>{(item, index) => (
            <View class={index() > 0 ? "border-t border-interactive-border" : ""}>
              <ProviderInstanceAccounts
                testID={part(id, `instance-${item().instance}`)}
                descriptor={descriptor()}
                identity={item()}
                first={index() === 0}
                last={index() === instanceIdentities().length - 1}
                sourceControl={props.sourceControl}
                providerSettings={accountSettings}
                authEntry={props.authEntryOf?.(item()) ?? null}
                identities={props.identities}
                identitiesError={props.identitiesError}
                refreshInstances={props.refreshInstances}
                refreshStatus={props.refreshStatus}
                setStatus={props.setStatus}
                providerLabel={props.providerLabel}
                onSaved={() => {
                  if (pendingIdentity()?.instance === item().instance) pendingIdentity.set(null);
                }}
              />
            </View>
          )}</Each>
        </View>
      </If>
      <If when={!props.settings.hasUnknownSettingsField(descriptor()) && canAddInstance() && isAddingInstance()}>
        <SettingsFieldRow
          testID={part(id, "instance-row")}
          label={translate(copy().instanceLabel, { provider: provider() })}
          info={translate(copy().instanceInfo)}
          description={instanceFailed() ? translate(copy().operationFailed) : undefined}
        >
          <View class={`${SETTINGS_CONTROL_CLUSTER_CLASS} flex-col gap-2 @xl:flex-row @xl:items-center`}>
            <Input
              testID={part(id, "instance-input")}
              class="h-8 w-full min-w-0 shrink rounded-md @xl:w-[13.875rem]"
              value={instanceInput()}
              onChange={(next) => instanceInput.set(next)}
              onSubmit={() => void applyInstance()}
              placeholder={descriptor().instances.placeholder}
              label={translate(copy().instanceLabel, { provider: provider() })}
            />
            <Button testID={part(id, "use-instance")} class="w-full @xl:w-auto" size="sm" onPress={() => void applyInstance()} label={translate(copy().useInstance)} />
            <Button testID={part(id, "cancel-instance")} class="w-full @xl:w-auto" size="sm" variant="ghost" onPress={closeInstanceForm} label={t("settings.common.actions.cancel")} />
          </View>
        </SettingsFieldRow>
      </If>
      <If when={!props.settings.hasUnknownSettingsField(descriptor()) && canAddInstance() && !isAddingInstance()}>
        <View class="flex-row">
          <Button testID={part(id, "add-instance")} size="sm" variant="outline" onPress={() => isAddingInstance.set(true)} label={translate(copy().addInstance)} />
        </View>
      </If>
    </>
  );

  const gitHubIdentity = computed<SourceControlIdentity | null>(() => {
    const instance = legacyInstance();
    return instance ? { provider: descriptor().id, instance } : null;
  });

  return (
    <IntegrationCatalogCard
      testID={id}
      settingsItem={`integrations.source-control.${descriptor().id}`}
      logo={<ProviderIcon descriptor={descriptor()} variant="fill" className="size-5 text-foreground" />}
      name={provider()}
      description={translate(copy().description, { provider: provider() })}
      status={statusLabel()}
      statusTone={connected() ? "success" : "neutral"}
      open={open()}
      onOpenChange={(next: boolean) => open.set(next)}
    >
      <View class="flex-col gap-3">
        <If when={gitHubIdentity() !== null}>
          <GitHubComAccountSection
            testID={part(id, "github-account")}
            authEntry={entryOf(props, gitHubIdentity())}
            refreshStatus={props.refreshStatus}
            refreshInstances={props.refreshInstances}
            setStatus={props.setStatus}
          />
          <SettingsControlGroup title={translate(copy().instancesTitle)} contentClass="gap-3">
            {instanceSetup()}
          </SettingsControlGroup>
        </If>
        <If when={gitHubIdentity() === null}>{instanceSetup()}</If>
      </View>
      {insecureHttpConfirm.dialog}
    </IntegrationCatalogCard>
  );
}

const entryOf = (props: SourceControlProviderCardProps, identity: SourceControlIdentity | null) =>
  identity ? props.authEntryOf?.(identity) : undefined;
