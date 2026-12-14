import { effect, signal, Text, untracked, View } from "nsh";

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
import { SETTINGS_CONTROL_CLUSTER_CLASS, SettingsControlGroup, SettingsFieldRow } from "./settings-section";

type SourceControl = NonNullable<ReturnType<typeof getRegisteredRuntimeAPIs>>["sourceControl"];
type AuthEntry = { status: SourceControlAuthStatus | null; isLoading: boolean; hasChecked: boolean };

export type SourceControlProviderCardProps = {
  descriptor: SourceControlProviderDescriptor;
  identities?: readonly SourceControlIdentity[];
  authEntryOf?: (identity: SourceControlIdentity) => AuthEntry | undefined;
  refreshInstances?: (sourceControl: SourceControl) => void;
  sourceControlProviderSettings?: Pick<
    typeof ProviderSettings,
    "providerSettingsCopy" | "hasUnknownSettingsField" | "needsInsecureHttpConfirmation" | "normalizeInstanceInput"
  >;
  testID?: string;
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export function SourceControlProviderCard(props: SourceControlProviderCardProps) {
  const insecureHttpConfirm = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, part(props.testID, "confirm"));
  const sourceControl = getRegisteredRuntimeAPIs()?.sourceControl;
  const open = signal(false);
  const pendingIdentity = signal<SourceControlIdentity | null>(null);
  const instanceInput = signal("");
  const isAddingInstance = signal(false);
  const instanceFailed = signal(false);
  const id = props.testID;

  effect(() => {
    const refresh = props.refreshInstances;
    if (sourceControl && refresh) untracked(() => refresh(sourceControl));
  });

  return () => {
    const settings = props.sourceControlProviderSettings;
    if (!sourceControl || !settings) return null;
    const { descriptor } = props;
    const copy = settings.providerSettingsCopy(descriptor);
    const provider = descriptor.label;
    const { instances } = descriptor;
    const legacyFlow = instances.legacyFlow?.kind === "github-com-device" ? instances.legacyFlow : null;
    const settingsItem = `integrations.source-control.${descriptor.id}`;
    const defaultIdentity: SourceControlIdentity | null =
      instances.defaultInstance && instances.defaultInstance !== legacyFlow?.instance ? { provider: descriptor.id, instance: instances.defaultInstance } : null;

    const providerIdentities = (props.identities ?? []).filter((item) => item.provider === descriptor.id);
    const instanceIdentities = providerIdentities.filter((item) => item.instance !== legacyFlow?.instance);
    const pending = pendingIdentity();
    if (pending && !instanceIdentities.some((item) => item.instance === pending.instance)) instanceIdentities.push(pending);
    if (instanceIdentities.length === 0 && defaultIdentity) instanceIdentities.push(defaultIdentity);
    const takesInstanceUrl = descriptor.settings.fields.some((field) => field.kind === "instance-url");
    const canAddInstance = takesInstanceUrl && (instances.multiple || instanceIdentities.length === 0);

    const legacyIdentity: SourceControlIdentity | null =
      legacyFlow && !providerIdentities.some((item) => item.instance === legacyFlow.instance) ? { provider: descriptor.id, instance: legacyFlow.instance } : null;
    const statusIdentities = legacyIdentity ? [...providerIdentities, legacyIdentity] : providerIdentities;
    const instanceEntries = statusIdentities.map((identity) => props.authEntryOf?.(identity));
    const validAccounts = instanceEntries
      .flatMap((entry) => (entry?.status?.status === "connected" ? entry.status.accounts : []))
      .filter((account) => account.status === "valid");
    const connectedAccount = validAccounts.find((account) => account.current) ?? validAccounts[0] ?? null;
    const connected = connectedAccount !== null;
    const isChecking = instanceEntries.some((entry) => entry?.isLoading && !entry.hasChecked);
    const statusLabel =
      isChecking && !connected
        ? t("common.loading")
        : connectedAccount
          ? validAccounts.length > 1
            ? t("settings.sourceControl.accounts.connectedCount", { count: validAccounts.length })
            : connectedAccount.user.username.trim() || translate(copy.connected)
          : translate(copy.notConnected);

    const applyInstance = async () => {
      const instance = settings.normalizeInstanceInput(descriptor, instanceInput());
      if (!instance) {
        instanceFailed.set(true);
        return;
      }
      const insecureHttp = settings.needsInsecureHttpConfirmation(instance);
      if (
        insecureHttp &&
        !(await insecureHttpConfirm.confirm({
          title: t("settings.sourceControl.instance.insecureHttp.title"),
          message: t("settings.sourceControl.instance.insecureHttp.message", { origin: instance, provider }),
          action: t("settings.sourceControl.instance.insecureHttp.action"),
          destructive: true,
        }))
      )
        return;
      pendingIdentity.set(insecureHttp ? { provider: descriptor.id, instance, insecureHttpConfirmed: true } : { provider: descriptor.id, instance });
      instanceInput.set("");
      isAddingInstance.set(false);
      instanceFailed.set(false);
    };

    const cancelAddInstance = () => {
      instanceInput.set("");
      isAddingInstance.set(false);
      instanceFailed.set(false);
    };

    const instanceSetup = settings.hasUnknownSettingsField(descriptor) ? (
      <Text testID={part(id, "update-app")} class="text-[12.5px] leading-[18px] text-muted-foreground">
        {translate(copy.updateApp, { provider })}
      </Text>
    ) : (
      <>
        {instanceIdentities.length > 0 ? (
          <View class="flex-col">
            {instanceIdentities.map((item, index) => (
              <View class={index > 0 ? "border-t border-interactive-border" : ""}>
                <Each of={[`${getRuntimeKey()}:${item.instance}`]}>{() => <ProviderInstanceAccounts
                  descriptor={descriptor}
                  identity={item}
                  sourceControl={sourceControl}
                  onSaved={pending?.instance === item.instance ? () => pendingIdentity.set(null) : undefined}
                />}</Each>
              </View>
            ))}
          </View>
        ) : null}
        {canAddInstance ? (
          isAddingInstance() ? (
            <SettingsFieldRow
              testID={part(id, "instance-row")}
              label={translate(copy.instanceLabel, { provider })}
              info={translate(copy.instanceInfo)}
              description={instanceFailed() ? translate(copy.operationFailed) : undefined}
            >
              <View class={`${SETTINGS_CONTROL_CLUSTER_CLASS} flex-col gap-2`}>
                <Input
                  testID={part(id, "instance-input")}
                  class="h-8 w-full min-w-0 rounded-md"
                  value={instanceInput()}
                  onChange={(next) => instanceInput.set(next)}
                  onSubmit={() => void applyInstance()}
                  placeholder={instances.placeholder}
                  label={translate(copy.instanceLabel, { provider })}
                />
                <Button testID={part(id, "use-instance")} class="w-full" size="sm" onPress={() => void applyInstance()} label={translate(copy.useInstance)} />
                <Button testID={part(id, "cancel-instance")} class="w-full" size="sm" variant="ghost" onPress={cancelAddInstance} label={t("settings.common.actions.cancel")} />
              </View>
            </SettingsFieldRow>
          ) : (
            <View class="flex-row">
              <Button testID={part(id, "add-instance")} size="sm" variant="outline" onPress={() => isAddingInstance.set(true)} label={translate(copy.addInstance)} />
            </View>
          )
        ) : null}
      </>
    );

    return (
      <IntegrationCatalogCard
        testID={id}
        settingsItem={settingsItem}
        logo={<ProviderIcon descriptor={descriptor} variant="fill" className="size-5 text-foreground" />}
        name={provider}
        description={translate(copy.description, { provider })}
        status={statusLabel}
        statusTone={connected ? "success" : "neutral"}
        open={open()}
        onOpenChange={(next: boolean) => open.set(next)}
      >
        <View class="flex-col gap-3">
          {legacyFlow ? (
            <>
              <GitHubComAccountSection />
              <SettingsControlGroup title={translate(copy.instancesTitle)} contentClass="gap-3">
                {instanceSetup}
              </SettingsControlGroup>
            </>
          ) : (
            instanceSetup
          )}
        </View>
        {insecureHttpConfirm.dialog}
      </IntegrationCatalogCard>
    );
  };
}
