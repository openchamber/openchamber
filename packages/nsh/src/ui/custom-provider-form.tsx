import { computed, effect, Image, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import {
  CUSTOM_PROVIDER_PROTOCOLS,
  EMPTY_CLIENT_CERTIFICATE,
  createEmptyCustomProviderForm,
  createHeaderRow,
  modelDiscoveryErrorSchema,
  modelDiscoveryResponseSchema,
  modelRowFromDiscovery,
  storedClientCertificateOf,
  validateCustomProvider,
  withPickedProtocol,
} from "@/components/sections/providers/custom-provider-form";
import type {
  ClientCertificateFields,
  CustomProviderFormState,
  CustomProviderPersistPlan,
  DiscoveredModel,
  FieldErrors,
  HeaderFieldErrors,
  ModelFieldErrors,
} from "@/components/sections/providers/custom-provider-form";
import { providerCreationAttempt } from "@/components/sections/providers/provider-creation-attempt";
import type { CustomProviderIcon } from "@/lib/customProviderIcons";
import { providerLogoUploadSupported } from "@/lib/customProviderLogos";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { useUIStore } from "@/stores/useUIStore";

import { Button } from "./button";
import { CanonicalProviderPicker } from "./canonical-provider-picker";
import type { ConnectableProvider } from "./canonical-provider-picker";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";
import { CustomProviderModelDiscovery } from "./custom-provider-model-discovery";
import { createProviderModelList } from "./custom-provider-model-list";
import { CustomProviderModelRow, INLINE_FIELD_LABEL_CLASS } from "./custom-provider-model-row";
import type { ModelTextField } from "./custom-provider-model-row";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { Input } from "./input/input";
import { ProviderDiscoveryMode } from "./provider-discovery-mode";
import { ProviderLogoImageControl } from "./provider-logo-image-control";
import { Select } from "./select";
import { SettingsInfoHint } from "./settings-info-hint";
import { SettingsProviderLogo } from "./settings-provider-logo";
import {
  SettingsSection,
  SettingsStackedField,
  SETTINGS_CONTROL_CLUSTER_CLASS,
  SETTINGS_FIELDS_STACK_CLASS,
  SETTINGS_HELPER_CLASS,
  SETTINGS_ICON_BUTTON_CLASS,
  SETTINGS_SECTION_TITLE_CLASS,
} from "./settings-section";
import { select } from "../state/bind";
import { t, translate } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";

const hasClientCertificate = (form: CustomProviderFormState | undefined): boolean =>
  Boolean(form?.tls && (form.tls.cert.trim() || form.tls.key.trim() || form.tls.passphrase.trim()));

export type CatalogProviders = ConnectableProvider[] | "loading" | "failed";

export type CustomProviderIconOption = { id: CustomProviderIcon; icon: IconName };

export type ModelDiscoveryRequest = {
  providerID?: string;
  baseURL: string;
  apiKey: string;
  headers: Record<string, string>;
  tls: ReturnType<typeof storedClientCertificateOf>;
  enrich: true;
  metadataProviderID: string;
};

export type CustomProviderFormProps = {
  directory?: string | null;
  existingProviderIDs: ReadonlySet<string>;
  catalogProviders: CatalogProviders;
  disabledProviders?: readonly string[];
  busy?: boolean;
  mode?: "create" | "edit";
  initialValues?: CustomProviderFormState;
  allowExistingAuth?: boolean;
  authFailureHint?: string | null;
  onSubmit: (plan: CustomProviderPersistPlan) => void | Promise<void>;
  onCancel?: () => void;
  onDisconnect?: () => void | Promise<void>;
  onOpenSavedProvider?: (id: string) => void;
  remote?: boolean;
  isProviderCreationPending?: (id: string) => boolean;
  hasProviderLogo?: (providerId: string) => boolean;
  customProviderIcons?: readonly CustomProviderIconOption[];
  logoUploadSupported?: boolean;
  logoPreviewUrl?: (file: File) => string | null;
  discoverModels?: (request: ModelDiscoveryRequest, directory: string | null | undefined) => Promise<DiscoveredModel[]>;
  testID?: string;
};

const ICON_OPTION_KEY = {
  server: "settings.providers.page.custom.field.icon.option.server",
  cloud: "settings.providers.page.custom.field.icon.option.cloud",
  database: "settings.providers.page.custom.field.icon.option.database",
  terminal: "settings.providers.page.custom.field.icon.option.terminal",
  code: "settings.providers.page.custom.field.icon.option.code",
  ai: "settings.providers.page.custom.field.icon.option.ai",
} as const satisfies Record<CustomProviderIcon, I18nKey>;

// React's CUSTOM_PROVIDER_ICONS (packages/ui/src/lib/customProviderIcons.ts), in its order: the form offers them
// unless the host passes its own list.
const CUSTOM_PROVIDER_ICONS: readonly CustomProviderIconOption[] = [
  { id: "server", icon: "server" },
  { id: "cloud", icon: "cloud" },
  { id: "database", icon: "database-2" },
  { id: "terminal", icon: "terminal-box" },
  { id: "code", icon: "code-box" },
  { id: "ai", icon: "brain-ai-3" },
];

type ModelCapabilityList = Extract<keyof CustomProviderFormState["models"][number], "inputCapabilities" | "outputCapabilities">;

const PROTOCOLS = ["openai-chat", "openai-responses", "anthropic-messages"] as const;

const ERROR_CLASS = "mt-1 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error";
const MONO_INPUT = "font-mono text-xs";

async function fetchProviderModels(request: ModelDiscoveryRequest, directory: string | null | undefined): Promise<DiscoveredModel[]> {
  const response = await runtimeFetch(nodeIdOfLocation(directory) ? "/api/provider/discover-models/machine" : "/api/provider/discover-models", {
    query: directory ? { directory } : { machineOnly: "1" },
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  const payload = await response.json().catch(() => null);
  const parsed = modelDiscoveryResponseSchema.safeParse(payload);
  if (!response.ok || !parsed.success) {
    throw new Error(modelDiscoveryErrorSchema.safeParse(payload).data?.error || t("settings.providers.page.custom.discovery.failed"));
  }
  return parsed.data.models;
}

export function CustomProviderForm(props: CustomProviderFormProps) {
  const isEdit = () => (props.mode ?? "create") === "edit";
  const busy = () => props.busy ?? false;
  const remote = () => props.remote ?? Boolean(nodeIdOfLocation(props.directory));
  const initial = untracked(() => props.initialValues);
  const form = signal<CustomProviderFormState>(initial ?? createEmptyCustomProviderForm());
  const { supportsDiscovery, discovery, hiddenBlankRow, setDiscovery, addRow, submittedForm } = createProviderModelList(props, form, (blankRow) => {
    if (blankRow) expandedRows.set(new Set([blankRow]));
    modelErrors.set([]);
  });
  const err = signal<FieldErrors>({});
  const modelErrors = signal<ModelFieldErrors[]>([]);
  const headerErrors = signal<HeaderFieldErrors[]>([]);
  const discovering = signal(false);
  const discoveryError = signal<string | null>(null);
  const discoveredModels = signal<DiscoveredModel[] | null>(null);
  const expandedRows = signal<ReadonlySet<string>>(new Set(initial ? [] : untracked(form).models.map((model) => model.row)));
  const certificateOpen = signal(hasClientCertificate(initial));
  let seededEditProviderId: string | null = null;
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const update = (next: (previous: CustomProviderFormState) => CustomProviderFormState) => form.set(next(untracked(form)));

  const unsupportedReference = () =>
    remote() && [form().apiKey, ...form().headers.flatMap(({ key, value }) => [key, value])].some((field) => /\{(?:env|file):/i.test(field));
  const logoProviderId = () => form().providerID.trim() || "custom";
  const savedId = () => form().providerID.trim();
  const pending = (id: string) => {
    if (props.isProviderCreationPending) return props.isProviderCreationPending(id);
    return Boolean(props.directory) && providerCreationAttempt(props.directory ?? "", id).pending();
  };
  const canOpenSaved = () => remote() && Boolean(props.directory) && props.existingProviderIDs.has(savedId()) && pending(savedId());
  const hasLogo = () => !remote() && (props.hasProviderLogo ? props.hasProviderLogo(logoProviderId()) : true);
  const customLogos = select(useUIStore, (state) => state.customProviderLogos);
  const storedLogo = () => !remote() && Boolean(customLogos()[logoProviderId()]);
  const pickedLogoFile = computed(() => {
    const logo = form().logo;
    return logo === null || logo === "removed" ? null : logo;
  });
  const pickedLogoUrl = signal<string | null>(null);
  effect(() => {
    const file = pickedLogoFile();
    const preview = props.logoPreviewUrl;
    if (!file || preview) {
      pickedLogoUrl.set(file && preview ? preview(file) : null);
      return;
    }
    const url = URL.createObjectURL(file);
    pickedLogoUrl.set(url);
    return () => URL.revokeObjectURL(url);
  });

  effect(() => {
    const values = props.initialValues;
    if (!values) return;
    const edit = isEdit();
    if (edit && seededEditProviderId === values.providerID) return;
    seededEditProviderId = edit ? values.providerID : null;
    untracked(() => {
      form.set(values);
      err.set({});
      modelErrors.set([]);
      headerErrors.set([]);
      expandedRows.set(new Set());
      certificateOpen.set(hasClientCertificate(values));
      discoveredModels.set(null);
    });
  });

  const canonicalOptions = (): ConnectableProvider[] => {
    const edited = form().providerID.trim();
    const listed = Array.isArray(props.catalogProviders) ? props.catalogProviders.filter((provider) => provider.id !== edited) : [];
    const saved = form().canonical;
    return saved && !listed.some((provider) => provider.id === saved) ? [{ id: saved, name: saved }, ...listed] : listed;
  };
  const canonicalNote = () => {
    const inherited = form().inheritedCanonical;
    if (inherited) {
      const catalog = props.catalogProviders;
      const name = (Array.isArray(catalog) && catalog.find((provider) => provider.id === inherited.provider)?.name) || inherited.provider;
      return t("settings.providers.page.custom.field.canonical.inherited", { provider: name, path: inherited.path });
    }
    return props.catalogProviders === "failed" ? t("settings.providers.page.custom.field.canonical.unavailable") : undefined;
  };

  const setField = (key: "providerID" | "name" | "baseURL" | "apiKey", value: string) => {
    update((previous) => ({ ...previous, [key]: value }));
    err.set({ ...untracked(err), [key]: undefined });
  };
  const setTls = (key: keyof ClientCertificateFields, value: string) => {
    update((previous) => ({ ...previous, tls: { ...(previous.tls ?? EMPTY_CLIENT_CERTIFICATE), [key]: value } }));
    err.set({ ...untracked(err), tlsCert: undefined, tlsKey: undefined });
  };
  const setModel = (index: number, key: ModelTextField, value: string) => {
    update((previous) => ({
      ...previous,
      models: previous.models.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value, metadataSource: "manual" } : row)),
    }));
    const next = [...untracked(modelErrors)];
    next[index] = { ...(next[index] ?? {}), [key]: undefined };
    modelErrors.set(next);
  };
  const setHeader = (index: number, key: "key" | "value", value: string) => {
    update((previous) => ({ ...previous, headers: previous.headers.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row)) }));
    const next = [...untracked(headerErrors)];
    next[index] = { ...(next[index] ?? {}), [key]: undefined };
    headerErrors.set(next);
  };

  const discoverModels = async () => {
    discovering.set(true);
    discoveryError.set(null);
    const current = untracked(form);
    try {
      const headers = Object.fromEntries(
        current.headers.map((header) => [header.key.trim(), header.value.trim()] as const).filter(([key, value]) => key && value),
      );
      const models = await (props.discoverModels ?? fetchProviderModels)(
        {
          providerID: isEdit() ? current.providerID : undefined,
          baseURL: current.baseURL,
          apiKey: current.apiKey,
          headers,
          tls: storedClientCertificateOf(current.tls),
          enrich: true,
          metadataProviderID: current.providerID,
        },
        props.directory,
      );
      discoveredModels.set(models);
    } catch (error) {
      discoveryError.set(error instanceof Error && error.message ? error.message : t("settings.providers.page.custom.discovery.failed"));
    } finally {
      discovering.set(false);
    }
  };

  const addDiscoveredModels = (selected: DiscoveredModel[]) => {
    update((previous) => {
      const existing = new Set(previous.models.map((model) => model.id.trim()).filter(Boolean));
      const added = selected.filter((model) => !existing.has(model.id)).map(modelRowFromDiscovery);
      const kept = previous.models.filter((model) => model.id.trim() || model.name.trim());
      return { ...previous, models: [...kept, ...added] };
    });
    modelErrors.set([]);
    discoveredModels.set(null);
  };

  const toggleRow = (row: string) => {
    const next = new Set(untracked(expandedRows));
    if (next.has(row)) next.delete(row);
    else next.add(row);
    expandedRows.set(next);
  };

  const toggleCapability = (index: number, target: ModelCapabilityList, capability: string) => {
    update((previous) => ({
      ...previous,
      models: previous.models.map((model, rowIndex) => {
        if (rowIndex !== index) return model;
        const values = model[target];
        const next = values.includes(capability) ? values.filter((value) => value !== capability) : [...values, capability];
        const field = target === "inputCapabilities" ? "input" : "output";
        return { ...model, [target]: next, capabilitiesKnown: { ...model.capabilitiesKnown, [field]: true }, metadataSource: "manual" };
      }),
    }));
  };

  const submit = async () => {
    if (busy() || unsupportedReference()) return;
    const current = untracked(form);
    const editing = isEdit() || (remote() && props.directory && pending(current.providerID.trim()));
    const output = validateCustomProvider({
      form: submittedForm(),
      t: translate,
      existingProviderIDs: props.existingProviderIDs,
      disabledProviders: props.disabledProviders ?? [],
      editingProviderID: editing ? current.providerID.trim() : undefined,
      allowExistingAuth: isEdit() && (props.allowExistingAuth ?? false),
    });
    err.set(output.err);
    modelErrors.set(output.models);
    headerErrors.set(output.headers);
    if (output.err.tlsCert || output.err.tlsKey) certificateOpen.set(true);
    const rowsWithErrors = current.models.filter((_, index) => Object.values(output.models[index] ?? {}).some(Boolean)).map((model) => model.row);
    if (rowsWithErrors.length > 0) expandedRows.set(new Set([...untracked(expandedRows), ...rowsWithErrors]));
    if (!output.result) return;
    await props.onSubmit(output.result);
  };

  const fieldError = (id: string, message: string | undefined) =>
    message ? (
      <Text testID={partID(`${id}-error`)} class={ERROR_CLASS}>
        {message}
      </Text>
    ) : null;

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
        class="mt-[1.5px] max-[1025px]:pointer-coarse:mt-0 self-start font-normal"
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
        class="mt-[1.5px] max-[1025px]:pointer-coarse:mt-0 self-start font-normal"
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

  return (
    <View testID={props.testID} class="flex-col">
      {providerSection()}
      {modelsSection()}
      {headersSection()}
      {!remote() ? certificateSection() : null}
      <View class="flex-row flex-wrap items-center gap-2 py-4">
        {props.onCancel ? (
          <Button
            testID={partID("back")}
            variant="outline"
            size="xs"
            class="font-normal"
            disabled={busy()}
            onPress={() => props.onCancel?.()}
            label={t("settings.providers.page.custom.actions.back")}
          />
        ) : null}
        {props.onDisconnect ? (
          <Button
            testID={partID("disconnect")}
            variant="destructive"
            size="xs"
            class="font-normal"
            disabled={busy()}
            onPress={() => void props.onDisconnect?.()}
            label={t("settings.providers.page.actions.disconnect")}
          />
        ) : null}
        <Button
          testID={partID("submit")}
          size="xs"
          class="font-normal"
          disabled={busy() || unsupportedReference()}
          onPress={() => void submit()}
          label={
            busy()
              ? t("settings.providers.page.actions.saving")
              : isEdit()
                ? t("settings.providers.page.custom.actions.update")
                : t("settings.providers.page.custom.actions.save")
          }
        />
      </View>
    </View>
  );
}
