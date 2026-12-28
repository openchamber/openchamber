import { Image, Text, untracked, View, type JSX } from "nsh";

import { createHeaderRow, CUSTOM_PROVIDER_PROTOCOLS, withPickedProtocol } from "@/components/sections/providers/custom-provider-form";
import { providerLogoUploadSupported } from "@/lib/customProviderLogos";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { CanonicalProviderPicker } from "./canonical-provider-picker";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";
import type { CustomProviderFormProps } from "./custom-provider-form";
import { CUSTOM_PROVIDER_ICONS, ICON_OPTION_KEY, MONO_INPUT, PROTOCOLS, type ModelCapabilityList } from "./custom-provider-form-model";
import type { ProviderFormState } from "./custom-provider-form-state";
import { CustomProviderModelDiscovery } from "./custom-provider-model-discovery";
import { CustomProviderModelRow, INLINE_FIELD_LABEL_CLASS, type ModelTextField } from "./custom-provider-model-row";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { ProviderDiscoveryMode } from "./provider-discovery-mode";
import { ProviderLogoImageControl } from "./provider-logo-image-control";
import { Select } from "./select";
import { SettingsInfoHint } from "./settings-info-hint";
import { SettingsProviderLogo } from "./settings-provider-logo";
import {
  SETTINGS_CONTROL_CLUSTER_CLASS,
  SETTINGS_FIELDS_STACK_CLASS,
  SETTINGS_HELPER_CLASS,
  SETTINGS_ICON_BUTTON_CLASS,
  SETTINGS_SECTION_TITLE_CLASS,
  SettingsSection,
  SettingsStackedField,
} from "./settings-section";

export function createProviderSections(state: ProviderFormState, props: CustomProviderFormProps) {
  const {
    partID, isEdit, canOpenSaved, savedId, form, setField, busy, err, fieldError, update, hasLogo, logoProviderId, pickedLogoUrl,
    storedLogo, remote, unsupportedReference, supportsDiscovery, discovery, setDiscovery, canonicalNote, canonicalOptions,
    discoverModels, discovering, discoveryError, discoveredModels, addDiscoveredModels, hiddenBlankRow, modelErrors, expandedRows,
    toggleRow, setModel, toggleCapability, addRow, setHeader, headerErrors, certificateOpen, setTls,
  } = state;

  const protocolLabel = (protocol: string) =>
    protocol === "openai-responses"
      ? t("settings.providers.page.custom.field.protocol.openaiResponses")
      : protocol === "anthropic-messages"
        ? t("settings.providers.page.custom.field.protocol.anthropicMessages")
        : t("settings.providers.page.custom.field.protocol.openaiChat");

  const iconButton = (id: string, label: string, pressed: boolean, onPress: () => void, child: JSX.Element) => (
    <Button
      testID={partID(`icon-${id}`)}
      variant={pressed ? "chip" : "ghost"}
      size="icon"
      class={`${SETTINGS_ICON_BUTTON_CLASS} ${pressed ? "text-foreground" : ""}`}
      accessibilityLabel={label}
      pressed={pressed}
      onPress={onPress}
    >
      {child}
    </Button>
  );

  const providerSection = () => (
    <SettingsSection
      testID={partID("provider")}
      title={isEdit() ? t("settings.providers.page.custom.editTitle") : t("settings.providers.page.custom.title")}
      settingsItem="providers.custom"
      contentClass={SETTINGS_FIELDS_STACK_CLASS}
    >
      <Text class={SETTINGS_HELPER_CLASS}>{t("settings.providers.page.custom.description")}</Text>
      {canOpenSaved() && props.onOpenSavedProvider ? (
        <Button
          testID={partID("open-saved")}
          size="xs"
          variant="outline"
          class="self-start"
          onPress={() => props.onOpenSavedProvider?.(savedId())}
          label={t("settings.sourceControl.actions.openProvider", { provider: savedId() })}
        />
      ) : null}
      {props.authFailureHint ? (
        <Text testID={partID("auth-failure")} accessibilityLiveRegion="polite" class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning">
          {props.authFailureHint}
        </Text>
      ) : null}

      <SettingsStackedField label={t("settings.providers.page.custom.field.providerID.label")} info={t("settings.providers.page.custom.field.providerID.info")}>
        <Input
          testID={partID("provider-id")}
          value={form().providerID}
          onChange={(value) => setField("providerID", value)}
          placeholder={t("settings.providers.page.custom.field.providerID.placeholder")}
          inputClass={MONO_INPUT}
          autoFocus={!isEdit()}
          disabled={isEdit() || busy()}
          invalid={Boolean(err().providerID)}
          label={t("settings.providers.page.custom.field.providerID.label")}
        />
        {fieldError("provider-id", err().providerID)}
      </SettingsStackedField>

      <SettingsStackedField label={t("settings.providers.page.custom.field.protocol.label")} info={t("settings.providers.page.custom.field.protocol.info")}>
        <Select
          testID={partID("protocol")}
          label={t("settings.providers.page.custom.field.protocol.label")}
          value={form().protocol}
          disabled={busy()}
          triggerClass="w-full"
          options={PROTOCOLS.map((value) => ({ value, title: protocolLabel(value) }))}
          renderValue={() => <Text>{protocolLabel(form().protocol)}</Text>}
          onValueChange={(protocol) => {
            const picked = PROTOCOLS.find((entry) => entry === protocol);
            if (!picked || !(picked in CUSTOM_PROVIDER_PROTOCOLS)) return;
            update((previous) => withPickedProtocol(previous, picked));
          }}
        />
      </SettingsStackedField>

      <SettingsStackedField label={t("settings.providers.page.custom.field.name.label")} info={t("settings.providers.page.custom.field.name.info")}>
        <Input
          testID={partID("name")}
          value={form().name}
          onChange={(value) => setField("name", value)}
          placeholder={t("settings.providers.page.custom.field.name.placeholder")}
          invalid={Boolean(err().name)}
          label={t("settings.providers.page.custom.field.name.label")}
        />
        {fieldError("name", err().name)}
      </SettingsStackedField>

      <SettingsStackedField label={t("settings.providers.page.custom.field.icon.label")} info={t("settings.providers.page.custom.field.icon.info")}>
        <View testID={partID("icons")} role="group" accessibilityLabel={t("settings.providers.page.custom.field.icon.label")} class="flex-row flex-wrap gap-1.5">
          {iconButton(
            "default",
            t("settings.providers.page.custom.field.icon.option.default"),
            form().icon === null,
            () => update((previous) => ({ ...previous, icon: null })),
            hasLogo() ? (
              <SettingsProviderLogo
                providerId={logoProviderId()}
                class="size-4"
                ignoreCustomIcon
                fallback={<Icon name="checkbox-blank-circle" class="size-4 text-muted-foreground" />}
              />
            ) : (
              <Icon name="checkbox-blank-circle" class="size-4 text-muted-foreground" />
            ),
          )}
          {(props.customProviderIcons ?? CUSTOM_PROVIDER_ICONS).map((entry) =>
            iconButton(
              entry.id,
              t(ICON_OPTION_KEY[entry.id]),
              form().icon === entry.id,
              () => update((previous) => ({ ...previous, icon: entry.id })),
              <Icon name={entry.icon} class="size-4" />,
            ),
          )}
        </View>
      </SettingsStackedField>

      {props.logoUploadSupported ?? providerLogoUploadSupported() ? (
        <SettingsStackedField label={t("settings.providers.page.logo.title")} info={t("settings.providers.page.logo.info")} settingsItem="providers.logo">
          <ProviderLogoImageControl
            preview={
              pickedLogoUrl() ? (
                <Image testID={partID("logo-preview")} src={pickedLogoUrl() ?? ""} accessibilityElementsHidden class="size-5 object-contain" />
              ) : form().logo === null && storedLogo() ? (
                <SettingsProviderLogo providerId={logoProviderId()} alt="" class="size-5" />
              ) : null
            }
            busy={busy()}
            onPick={(file: File) => update((previous) => ({ ...previous, logo: file }))}
            onRemove={() => update((previous) => ({ ...previous, logo: "removed" }))}
          />
        </SettingsStackedField>
      ) : null}

      <SettingsStackedField label={t("settings.providers.page.custom.field.baseURL.label")} info={t("settings.providers.page.custom.field.baseURL.info")}>
        <Input
          testID={partID("base-url")}
          value={form().baseURL}
          onChange={(value) => setField("baseURL", value)}
          placeholder={t("settings.providers.page.custom.field.baseURL.placeholder")}
          inputClass={MONO_INPUT}
          invalid={Boolean(err().baseURL)}
          label={t("settings.providers.page.custom.field.baseURL.label")}
        />
        {fieldError("base-url", err().baseURL)}
      </SettingsStackedField>

      <SettingsStackedField
        label={t("settings.providers.page.custom.field.apiKey.label")}
        info={
          remote()
            ? t("settings.providers.page.custom.remoteCredentials")
            : isEdit() && props.allowExistingAuth
              ? t("settings.providers.page.custom.field.apiKey.editInfo")
              : t("settings.providers.page.custom.field.apiKey.info")
        }
      >
        <Input
          testID={partID("api-key")}
          masked
          value={form().apiKey}
          onChange={(value) => setField("apiKey", value)}
          placeholder={
            remote()
              ? "sk-…"
              : isEdit() && props.allowExistingAuth
                ? t("settings.providers.page.custom.field.apiKey.editPlaceholder")
                : t("settings.providers.page.custom.field.apiKey.placeholder")
          }
          inputClass={MONO_INPUT}
          invalid={Boolean(err().apiKey)}
          label={t("settings.providers.page.custom.field.apiKey.label")}
        />
        {fieldError("api-key", err().apiKey)}
        {unsupportedReference() ? (
          <Text testID={partID("remote-credentials")} role="alert" class={SETTINGS_HELPER_CLASS}>
            {t("settings.providers.page.custom.remoteCredentials")}
          </Text>
        ) : null}
      </SettingsStackedField>
    </SettingsSection>
  );

  const modelsSection = () => (
    <SettingsSection testID={partID("models")} title={t("settings.providers.page.custom.models.title")} contentClass={SETTINGS_FIELDS_STACK_CLASS}>
      <If when={supportsDiscovery()}>
        <ProviderDiscoveryMode testID={partID("list")} discovery={discovery()} disabled={busy()} onChange={setDiscovery} />
      </If>
      {!remote() ? (
        <SettingsStackedField
          label={t("settings.providers.page.custom.field.canonical.label")}
          info={t("settings.providers.page.custom.field.canonical.info")}
          description={canonicalNote()}
          descriptionPlacement="after"
        >
          <CanonicalProviderPicker
            testID={partID("canonical")}
            value={form().canonical ?? ""}
            providers={canonicalOptions()}
            loading={props.catalogProviders === "loading"}
            disabled={busy()}
            onSelect={(value: string) => update((previous) => ({ ...previous, canonical: value || (previous.canonical === null ? null : "") }))}
          />
        </SettingsStackedField>
      ) : null}

      <If when={!discovery()}>
        <View class={`${SETTINGS_CONTROL_CLUSTER_CLASS} gap-2`}>
          <View class="flex-row items-center gap-1.5">
            <Button
              testID={partID("discover")}
              variant="outline"
              size="xs"
              class="font-normal"
              onPress={() => void discoverModels()}
              disabled={busy() || discovering() || unsupportedReference() || !form().baseURL.trim()}
            >
              <Icon name="search" class="size-3.5" />
              <Text>{discovering() ? t("settings.providers.page.custom.discovery.fetching") : t("settings.providers.page.custom.discovery.fetch")}</Text>
            </Button>
            <SettingsInfoHint>{t("settings.providers.page.custom.discovery.info")}</SettingsInfoHint>
          </View>
          {discoveryError() ? (
            <Text testID={partID("discovery-error")} role="alert" class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">
              {discoveryError() ?? ""}
            </Text>
          ) : null}
          {discoveredModels() ? (
            <CustomProviderModelDiscovery
              testID={partID("discovery")}
              models={discoveredModels() ?? []}
              existingIds={new Set(form().models.map((model) => model.id.trim()).filter(Boolean))}
              onAdd={addDiscoveredModels}
              onCancel={() => discoveredModels.set(null)}
            />
          ) : null}
        </View>
      </If>

      <If when={!hiddenBlankRow() && form().models.length > 0}>
        <View class={SETTINGS_CONTROL_CLUSTER_CLASS}>
          <Each of={form().models} key={(model) => model.row}>{(model, index) => (
            <CustomProviderModelRow
              testID={partID(`model-${index()}`)}
              model={model()}
              errors={modelErrors()[index()]}
              expanded={expandedRows().has(model().row)}
              onToggle={() => toggleRow(model().row)}
              onChange={(key: ModelTextField, value: string) => setModel(index(), key, value)}
              onToggleCapability={(target: ModelCapabilityList, capability: string) => toggleCapability(index(), target, capability)}
              onToolsChange={(tools: boolean) =>
                update((previous) => ({
                  ...previous,
                  models: previous.models.map((entry, rowIndex) =>
                    rowIndex === index() ? { ...entry, tools, capabilitiesKnown: { ...entry.capabilitiesKnown, tools: true }, metadataSource: "manual" } : entry,
                  ),
                }))
              }
              onImageGenerationChange={(imageGeneration: boolean) =>
                update((previous) => ({
                  ...previous,
                  models: previous.models.map((entry, rowIndex) => (rowIndex === index() ? { ...entry, type: imageGeneration ? "image" : "chat" } : entry)),
                }))
              }
              onRemove={
                discovery() || form().models.length > 1
                  ? () => {
                      const at = index();
                      update((previous) => ({ ...previous, models: previous.models.filter((_, rowIndex) => rowIndex !== at) }));
                      modelErrors.set(untracked(modelErrors).filter((_, rowIndex) => rowIndex !== at));
                    }
                  : undefined
              }
            />
          )}</Each>
        </View>
      </If>
      <Button
        testID={partID("add-model")}
        variant="outline"
        size="xs"
        class="mt-[0.09375rem] max-[1025px]:pointer-coarse:mt-0 self-start font-normal"
        label={t("settings.providers.page.custom.models.add")}
        onPress={() => {
          const row = addRow();
          modelErrors.set([...untracked(modelErrors), {}]);
          expandedRows.set(new Set([...untracked(expandedRows), row.row]));
        }}
      />
    </SettingsSection>
  );

  const headersSection = () => (
    <SettingsSection testID={partID("headers")} title={t("settings.providers.page.custom.headers.title")} contentClass={SETTINGS_FIELDS_STACK_CLASS}>
      <Text class={SETTINGS_HELPER_CLASS}>{t("settings.providers.page.custom.headers.description")}</Text>
      <Each of={form().headers} key={(header) => header.row}>{(header, index) => (
        <View testID={partID(`header-${index()}`)} class={`${SETTINGS_CONTROL_CLUSTER_CLASS} gap-2`}>
          <View class="flex-row items-start gap-2">
            <View class="min-w-0 flex-1 gap-2">
              <View>
                <Text class={INLINE_FIELD_LABEL_CLASS}>{t("settings.providers.page.custom.headers.keyLabel")}</Text>
                <Input
                  testID={partID(`header-${index()}-key`)}
                  value={header().key}
                  onChange={(value) => setHeader(index(), "key", value)}
                  placeholder={t("settings.providers.page.custom.headers.keyPlaceholder")}
                  class="mt-1"
                  inputClass={MONO_INPUT}
                  label={t("settings.providers.page.custom.headers.keyLabel")}
                />
                {fieldError(`header-${index()}-key`, headerErrors()[index()]?.key)}
              </View>
              <View>
                <Text class={INLINE_FIELD_LABEL_CLASS}>{t("settings.providers.page.custom.headers.valueLabel")}</Text>
                <Input
                  testID={partID(`header-${index()}-value`)}
                  value={header().value}
                  onChange={(value) => setHeader(index(), "value", value)}
                  placeholder={t("settings.providers.page.custom.headers.valuePlaceholder")}
                  class="mt-1"
                  inputClass={MONO_INPUT}
                  label={t("settings.providers.page.custom.headers.valueLabel")}
                />
                {fieldError(`header-${index()}-value`, headerErrors()[index()]?.value)}
              </View>
            </View>
            <Button
              testID={partID(`header-${index()}-remove`)}
              variant="ghost"
              size="icon"
              class={SETTINGS_ICON_BUTTON_CLASS}
              disabled={form().headers.length <= 1}
              accessibilityLabel={t("settings.providers.page.custom.headers.remove")}
              onPress={() => {
                const at = index();
                if (untracked(form).headers.length <= 1) return;
                update((previous) => ({ ...previous, headers: previous.headers.filter((_, rowIndex) => rowIndex !== at) }));
                headerErrors.set(untracked(headerErrors).filter((_, rowIndex) => rowIndex !== at));
              }}
            >
              <Icon name="delete-bin" class="size-4" />
            </Button>
          </View>
        </View>
      )}</Each>
      <Button
        testID={partID("add-header")}
        variant="outline"
        size="xs"
        class="mt-[0.09375rem] max-[1025px]:pointer-coarse:mt-0 self-start font-normal"
        label={t("settings.providers.page.custom.headers.add")}
        onPress={() => {
          update((previous) => ({ ...previous, headers: [...previous.headers, createHeaderRow()] }));
          headerErrors.set([...untracked(headerErrors), {}]);
        }}
      />
    </SettingsSection>
  );

  const certificateSection = () => (
    <Collapsible testID={partID("tls")} open={certificateOpen()} onOpenChange={(open) => certificateOpen.set(open)}>
      <CollapsibleTrigger testID={partID("tls-trigger")} class="-mx-2 mt-8 w-auto self-start justify-start gap-1.5">
        <Text class={SETTINGS_SECTION_TITLE_CLASS}>{t("settings.providers.page.custom.tls.title")}</Text>
        <Icon name={certificateOpen() ? "arrow-up-s" : "arrow-down-s"} class="h-4 w-4 text-muted-foreground" />
      </CollapsibleTrigger>
      <CollapsibleContent class={`${SETTINGS_FIELDS_STACK_CLASS} pt-3`}>
        <Text class={SETTINGS_HELPER_CLASS}>{t("settings.providers.page.custom.tls.description")}</Text>
        <SettingsStackedField label={t("settings.providers.page.custom.tls.cert.label")} info={t("settings.providers.page.custom.tls.cert.info")}>
          <Input
            testID={partID("tls-cert")}
            value={form().tls?.cert ?? ""}
            onChange={(value) => setTls("cert", value)}
            placeholder={t("settings.providers.page.custom.tls.cert.placeholder")}
            inputClass={MONO_INPUT}
            invalid={Boolean(err().tlsCert)}
            label={t("settings.providers.page.custom.tls.cert.label")}
          />
          {fieldError("tls-cert", err().tlsCert)}
        </SettingsStackedField>
        <SettingsStackedField label={t("settings.providers.page.custom.tls.key.label")} info={t("settings.providers.page.custom.tls.key.info")}>
          <Input
            testID={partID("tls-key")}
            value={form().tls?.key ?? ""}
            onChange={(value) => setTls("key", value)}
            placeholder={t("settings.providers.page.custom.tls.key.placeholder")}
            inputClass={MONO_INPUT}
            invalid={Boolean(err().tlsKey)}
            label={t("settings.providers.page.custom.tls.key.label")}
          />
          {fieldError("tls-key", err().tlsKey)}
        </SettingsStackedField>
        <SettingsStackedField label={t("settings.providers.page.custom.tls.passphrase.label")} info={t("settings.providers.page.custom.tls.passphrase.info")}>
          <Input
            testID={partID("tls-passphrase")}
            masked
            value={form().tls?.passphrase ?? ""}
            onChange={(value) => setTls("passphrase", value)}
            placeholder={t("settings.providers.page.custom.tls.passphrase.placeholder")}
            inputClass={MONO_INPUT}
            label={t("settings.providers.page.custom.tls.passphrase.label")}
          />
        </SettingsStackedField>
      </CollapsibleContent>
    </Collapsible>
  );

  return { providerSection, modelsSection, headersSection, certificateSection };
}

export type ProviderSections = ReturnType<typeof createProviderSections>;
