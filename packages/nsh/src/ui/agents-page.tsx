import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";

import type { McpServerStatus } from "@/lib/opencode/model";
import { findCatalogModel } from "@/lib/opencode/model";
import type {
  AgentConfig,
  AgentEntityEnvelope,
  AgentMutationResult,
  AgentRequest,
  AgentRequestBody,
  AgentScope,
  AgentWithExtras,
  PermissionRule,
} from "@/stores/useAgentsStore";
import type { AutosaveResult } from "@/components/sections/shared/SettingsAutosave";
import type { PermissionModel } from "@/components/sections/agents/agentPermissionModel";
import { sameFields, type Baseline, type FormState } from "@/components/sections/agents/agentFormBaseline";
import { isHexColor } from "@/lib/colorPresets";
import { modelVariantNames } from "@/lib/modelVariants";
import { formatModelSelection, parseModelIdentifier, parseModelSelection } from "@/lib/modelIdentifier";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { t } from "../lib/i18n";
import { AgentPermissionsEditor, type AgentPermissionsEnvelope, type PermissionsSaveHandle } from "./agent-permissions-editor";
import { Button } from "./button";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { ModelSelector } from "./model-selector";
import { NumberInput } from "./number-input/number-input";
import { Select } from "./select";
import { SettingsColorField } from "./settings-color-field";
import { SettingsLegacyFormatNote } from "./settings-legacy-format-note";
import { SettingsPageLayout } from "./settings-page-layout";
import {
  SettingsChipGroup,
  SettingsFieldRow,
  SettingsSection,
  SettingsStackedField,
  SETTINGS_HELPER_CLASS,
  SETTINGS_ICON_BUTTON_CLASS,
  SETTINGS_NUMBER_INPUT_CLASS,
} from "./settings-section";
import { Textarea } from "./textarea";
import { toast } from "./toast";

export type AgentVariantProvider = {
  id: string;
  models: Array<{ id: string; modelID: string; variants: Array<{ id: string }> }>;
};

export type AgentsPageDraft = {
  name: string;
  scope: AgentScope;
  description?: string;
  model?: string | null;
  system?: string;
  steps?: number | null;
  temperature?: number | null;
  top_p?: number | null;
  mode?: "primary" | "subagent" | "all";
  permissions?: PermissionRule[];
  hidden?: boolean;
};

export type AgentsPageProps = {
  selectedAgentName?: string | null;
  selectedAgent?: AgentWithExtras | null;
  agents?: readonly { name: string }[];
  agentDraft?: AgentsPageDraft | null;
  setAgentDraft?: (draft: AgentsPageDraft | null) => void;
  setSelectedAgent?: (name: string | null) => void;
  settingsDirectory?: string | null;
  projectScopeAvailable?: boolean;
  providers?: AgentVariantProvider[];
  fetchAgentEntity?: (name: string, directory?: string | null) => Promise<AgentEntityEnvelope | null>;
  createAgent?: (config: AgentConfig, directory?: string | null) => Promise<AgentMutationResult>;
  updateAgent?: (name: string, config: Partial<AgentConfig>, directory?: string | null) => Promise<AgentMutationResult>;
  fetchAgentPermissions?: (name: string, directory?: string | null) => Promise<AgentPermissionsEnvelope | null>;
  loadMcpConfigs?: (options: { directory?: string | null }) => Promise<boolean>;
  mcpServers?: readonly { name: string }[];
  mcpStatus?: Readonly<Partial<Record<string, McpServerStatus>>>;
  configuredAgentColor?: (stored: string | null | undefined) => string | null;
  testID?: string;
};

type Mode = FormState["mode"];
type FormFields = Omit<FormState, "draftName" | "draftScope">;
type StoredAt = { legacy: boolean; path: string | null; source: AgentEntityEnvelope["source"] };
type SaveRoutine = () => Promise<AutosaveResult>;

const AUTOSAVE_UNCHANGED: AutosaveResult = { ok: true, changed: false };
const AUTOSAVE_SAVED: AutosaveResult = { ok: true, changed: true };
const MIGRATED_COLOR_PLACEHOLDER = "#aaaaaa";

const defaultConfiguredAgentColor = (color: string | null | undefined): string | null => {
  const value = color?.trim();
  if (!value || !isHexColor(value) || value.toLowerCase() === MIGRATED_COLOR_PLACEHOLDER) return null;
  return value;
};

const getVariantOptionsForModel = (providers: AgentVariantProvider[], modelValue: string): string[] => {
  const parsedModel = parseModelIdentifier(modelValue);
  if (!parsedModel) return [];
  const provider = providers.find((item) => item.id === parsedModel.providerId);
  const model = findCatalogModel(provider?.models, parsedModel.modelId);
  return modelVariantNames(model);
};

const EMPTY_AGENTS: readonly { name: string }[] = [];
const EMPTY_PROVIDERS: AgentVariantProvider[] = [];

export function AgentsPage(props: AgentsPageProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const dir = () => props.settingsDirectory ?? null;
  const storedAgentColor = (stored: string | null | undefined): string =>
    (props.configuredAgentColor ?? defaultConfiguredAgentColor)(stored)?.toLowerCase() ?? "";

  const selectedAgentName = () => props.selectedAgentName ?? null;
  const selectedAgent = () => (selectedAgentName() ? props.selectedAgent ?? null : null);
  const isNewAgent = computed(() => Boolean(props.agentDraft && props.agentDraft.name === selectedAgentName() && !selectedAgent()));
  const runtimeDescription = () => (isNewAgent() ? "" : selectedAgent()?.description?.trim() ?? "");
  const runtimeSystem = () => (isNewAgent() ? "" : (selectedAgent()?.system ?? "").trim());

  const draftName = signal("");
  const draftScope = signal<AgentScope>("user");
  const description = signal("");
  const mode = signal<Mode>("subagent");
  const model = signal("");
  const variant = signal("");
  const editingCustomVariant = signal(false);
  const steps = signal<number | undefined>(undefined);
  const temperature = signal<number | undefined>(undefined);
  const topP = signal<number | undefined>(undefined);
  const system = signal("");
  const color = signal("");
  const isCreating = signal(false);
  const storedAt = signal<StoredAt | null>(null);

  const baselines = new Map<string, Baseline>();
  const selectionKey = computed(() => JSON.stringify([selectedAgentName(), dir(), isNewAgent()]));
  const permissionsSaves = new Map<string, PermissionsSaveHandle>();
  const leftPermissionsSaves = new Map<string, PermissionsSaveHandle[]>();
  const permissionsRevision = signal(0);
  let hydratedSelectionNow: string | null = null;
  const hydratedSelection = signal<string | null>(null);
  const failedSelection = signal<string | null>(null);
  const readAttempt = signal(0);
  const formReady = () => isNewAgent() || hydratedSelection() === selectionKey();

  const currentFields = (): FormFields => ({
    description: description(),
    mode: mode(),
    model: model(),
    variant: variant(),
    steps: steps(),
    temperature: temperature(),
    topP: topP(),
    system: system(),
    color: color(),
  });

  const variantOptions = computed(() => getVariantOptionsForModel(props.providers ?? EMPTY_PROVIDERS, model()));
  const showCustomVariant = () => Boolean(
    editingCustomVariant() || (model() && variantOptions().length === 0) || (variant() && !variantOptions().includes(variant())),
  );

  const registerPermissionsSave = (key: string) => (handle: PermissionsSaveHandle, mounted: boolean) => {
    const left = leftPermissionsSaves.get(key) ?? [];
    if (mounted) {
      permissionsSaves.set(key, handle);
      leftPermissionsSaves.set(key, left.filter((entry) => entry !== handle));
      return;
    }
    if (permissionsSaves.get(key) !== handle) return;
    permissionsSaves.delete(key);
    if (handle.change) leftPermissionsSaves.set(key, [...left, handle]);
  };

  const takeKeptPermissionsChange = (key: string) => (): PermissionModel | null => {
    const kept = leftPermissionsSaves.get(key) ?? [];
    leftPermissionsSaves.delete(key);
    return [...kept].reverse().find((handle) => handle.change !== null)?.change ?? null;
  };

  effect(() => {
    const draft = props.agentDraft;
    if (!isNewAgent() || !draft) return;
    const key = selectionKey();
    untracked(() => {
      hydratedSelectionNow = null;
      hydratedSelection.set(null);
      const parsedModel = parseModelSelection(draft.model);
      const form: FormState = {
        draftName: draft.name || "",
        draftScope: draft.scope || "user",
        description: draft.description || "",
        mode: draft.mode || "subagent",
        model: parsedModel ? `${parsedModel.providerID}/${parsedModel.modelID}` : "",
        variant: parsedModel?.variant || "",
        steps: draft.steps ?? undefined,
        temperature: draft.temperature ?? undefined,
        topP: draft.top_p ?? undefined,
        system: draft.system || "",
        color: "",
      };
      storedAt.set(null);
      draftName.set(form.draftName);
      draftScope.set(form.draftScope);
      description.set(form.description);
      mode.set(form.mode);
      model.set(form.model);
      variant.set(form.variant);
      steps.set(form.steps);
      temperature.set(form.temperature);
      topP.set(form.topP);
      system.set(form.system);
      color.set(form.color);
      baselines.set(key, { form, entity: {} });
    });
  });

  effect(() => {
    const name = selectedAgentName();
    const isNew = isNewAgent();
    const agent = selectedAgent();
    const directory = dir();
    const key = selectionKey();
    readAttempt();
    if (isNew || !name) return;
    let cancelled = false;
    const fetchEntity = props.fetchAgentEntity;
    void (async () => {
      const envelope = fetchEntity ? await fetchEntity(name, directory) : null;
      if (cancelled || untracked(selectionKey) !== key) return;
      if (!envelope) {
        if (hydratedSelectionNow !== key) failedSelection.set(key);
        return;
      }
      failedSelection.set(null);
      const entity = envelope.config;
      const parsedModel = parseModelSelection(entity.model);
      const body = entity.request?.body;
      const next: FormState = {
        draftName: "",
        draftScope: "user",
        description: entity.description || "",
        mode: entity.mode || agent?.mode || "subagent",
        model: parsedModel ? `${parsedModel.providerID}/${parsedModel.modelID}` : "",
        variant: parsedModel?.variant || "",
        steps: entity.steps ?? undefined,
        temperature: body?.temperature,
        topP: body?.top_p,
        system: entity.system || "",
        color: storedAgentColor(entity.color),
      };
      const saved = baselines.get(key)?.form;
      const current = untracked(currentFields);
      const dirty = saved !== undefined && !sameFields(current, saved);
      storedAt.set({ legacy: envelope.legacy === true, path: envelope.path, source: envelope.source });
      if (hydratedSelectionNow === key && dirty && saved) {
        baselines.set(key, { form: saved, entity });
        return;
      }
      hydratedSelectionNow = key;
      description.set(next.description);
      mode.set(next.mode);
      model.set(next.model);
      variant.set(next.variant);
      steps.set(next.steps);
      temperature.set(next.temperature);
      topP.set(next.topP);
      system.set(next.system);
      color.set(next.color);
      baselines.set(key, { form: next, entity });
      hydratedSelection.set(key);
    })();
    return () => {
      cancelled = true;
    };
  });

  const buildConfig = (agentName: string, baseline: Baseline | undefined): AgentConfig => untracked(() => {
    const parsedModel = parseModelIdentifier(model().trim());
    const joinedModel = parsedModel
      ? formatModelSelection({ providerID: parsedModel.providerId, modelID: parsedModel.modelId, variant: variant().trim() || undefined })
      : null;

    const storedRequest = baseline?.entity.request;
    const body: AgentRequestBody = { ...storedRequest?.body };
    const temperatureValue = temperature();
    const topPValue = topP();
    if (temperatureValue === undefined) delete body.temperature;
    else body.temperature = temperatureValue;
    if (topPValue === undefined) delete body.top_p;
    else body.top_p = topPValue;

    const headers = storedRequest?.headers;
    const request: AgentRequest = {};
    if (headers && Object.keys(headers).length > 0) request.headers = headers;
    if (Object.keys(body).length > 0) request.body = body;

    const isNew = isNewAgent();
    const draft = props.agentDraft;
    const trimmedDescription = description().trim();
    const trimmedSystem = system().trim();
    const config: AgentConfig = {
      name: agentName,
      mode: mode(),
      model: joinedModel,
      steps: steps() ?? null,
      system: trimmedSystem || (isNew ? undefined : null),
      request: Object.keys(request).length > 0 ? request : null,
    };
    if (trimmedDescription) config.description = trimmedDescription;
    if (color() !== (baseline?.form.color ?? "")) config.color = color() || null;
    if (isNew && draftScope()) config.scope = draftScope();
    if (isNew && draft?.hidden !== undefined) config.hidden = draft.hidden;
    if (isNew && draft?.permissions?.length) config.permissions = draft.permissions;
    return config;
  });

  const prepareSave = (): SaveRoutine => untracked(() => {
    const key = selectionKey();
    const agentName = selectedAgentName()?.trim();
    const isNew = isNewAgent();
    const hydrated = hydratedSelection();
    const fields = currentFields();
    const directory = dir();
    const configFor = (baseline: Baseline | undefined) => buildConfig(agentName ?? "", baseline);
    const preparedConfig = configFor(baselines.get(key));
    return async () => {
      const baseline = baselines.get(key);
      const saved = baseline?.form;
      if (isNew || !agentName) return AUTOSAVE_UNCHANGED;

      const left = leftPermissionsSaves.get(key) ?? [];
      leftPermissionsSaves.delete(key);
      let permissionsResult = AUTOSAVE_UNCHANGED;
      for (const handle of left) {
        const result = await handle.save();
        if (permissionsResult.ok && (!result.ok || result.changed)) permissionsResult = result;
      }
      const mounted = permissionsSaves.get(key);
      const mountedResult = mounted ? await mounted.save() : AUTOSAVE_UNCHANGED;
      if (mounted && permissionsResult.ok && permissionsResult.changed && mountedResult.ok && !mountedResult.changed) {
        permissionsRevision.set(untracked(permissionsRevision) + 1);
      }
      if (permissionsResult.ok && (!mountedResult.ok || mountedResult.changed)) permissionsResult = mountedResult;
      if (!saved || hydrated !== key) return permissionsResult;
      if (sameFields(fields, saved)) return permissionsResult;
      if (!permissionsResult.ok) return permissionsResult;

      const config = baseline === baselines.get(key) ? preparedConfig : configFor(baseline);
      const update = props.updateAgent;
      const result: AgentMutationResult = update ? await update(agentName, config, directory) : { ok: false };
      if (!result.ok) return { ok: false, reason: t("settings.agents.page.toast.updateFailed") };
      const current = baselines.get(key);
      const onScreen = untracked(selectionKey) === key;
      if (!current || (onScreen && !sameFields(untracked(currentFields), fields))) return AUTOSAVE_SAVED;

      baselines.set(key, {
        entity: {
          ...current.entity,
          model: config.model,
          system: config.system ?? undefined,
          steps: config.steps,
          request: config.request ?? undefined,
        },
        form: { ...saved, ...fields },
      });
      return AUTOSAVE_SAVED;
    };
  });

  let mounted = true;
  cleanup(() => {
    mounted = false;
  });
  let inFlight = false;
  let saveRequested = false;
  const followUps = new Map<string, SaveRoutine>();

  const drain = async (firstScope: string, firstRun: SaveRoutine) => {
    inFlight = true;
    try {
      let scope = firstScope;
      let run = firstRun;
      while (true) {
        let result: AutosaveResult;
        try {
          result = await run();
        } catch (error) {
          result = { ok: false, reason: error instanceof Error ? error.message : String(error) };
        }
        if (!mounted) return;
        const superseded = followUps.has(scope);
        if (!result.ok && !superseded) {
          toast.error(t("settings.common.status.saveFailedReason", { reason: result.reason }));
        }
        const next = followUps.entries().next();
        if (next.done) return;
        const [nextScope, routine] = next.value;
        followUps.delete(nextScope);
        scope = nextScope;
        run = routine;
      }
    } finally {
      inFlight = false;
    }
  };

  const requestSave = () => {
    if (saveRequested) return;
    saveRequested = true;
    queueMicrotask(() => {
      saveRequested = false;
      if (!mounted) return;
      const scope = untracked(selectionKey);
      const routine = prepareSave();
      if (inFlight) {
        followUps.set(scope, routine);
        return;
      }
      void drain(scope, routine);
    });
  };

  const handleCreate = async () => {
    const agentName = draftName().trim().replace(/\s+/g, "-");
    if (!agentName) {
      toast.error(t("settings.agents.sidebar.toast.agentNameRequired"));
      return;
    }
    if ((props.agents ?? EMPTY_AGENTS).some((agent) => agent.name === agentName)) {
      toast.error(t("settings.agents.sidebar.toast.agentExists"));
      return;
    }

    isCreating.set(true);
    const draft = props.agentDraft;
    const selectedName = selectedAgentName();
    const runtimeActive = captureRuntimeInstance();
    const draftActive = () => runtimeActive() && props.agentDraft === draft;
    try {
      const create = props.createAgent;
      const result = create ? await create(buildConfig(agentName, baselines.get(untracked(selectionKey))), dir()) : { ok: false };
      if (!draftActive()) return;
      if (result.ok) {
        props.setAgentDraft?.(null);
        if ((props.selectedAgentName ?? null) === selectedName) props.setSelectedAgent?.(agentName);
        toast.success(t("settings.agents.page.toast.created"));
      } else {
        toast.error(t("settings.agents.page.toast.createFailed"));
      }
    } catch (error) {
      if (!runtimeActive()) return;
      const message = error instanceof Error && error.message ? error.message : t("settings.agents.page.toast.saveUnexpectedError");
      toast.error(message);
    } finally {
      isCreating.set(false);
    }
  };

  const handleCancelCreate = () => {
    props.setAgentDraft?.(null);
    props.setSelectedAgent?.(null);
  };

  const clearButton = (testID: string, label: string, onPress: () => void) => (
    <Button
      testID={id(testID)}
      size="sm"
      variant="ghost"
      disabled={!formReady()}
      onPress={onPress}
      class={SETTINGS_ICON_BUTTON_CLASS}
      accessibilityLabel={label}
    >
      <Icon name="close" class="h-3.5 w-3.5" />
    </Button>
  );

  const infoLines = (first: string, second: string) => (
    <View class="gap-1">
      <Text>{first}</Text>
      <Text>{second}</Text>
    </View>
  );

  const editorKey = computed(() => `${selectionKey()}#${permissionsRevision()}`);

  const emptyState = (
    <View testID={props.testID} class="flex h-full items-center justify-center">
      <View testID={id("empty")} class="items-center text-center text-muted-foreground">
        <Icon name="robot-2" class="mx-auto mb-3 h-12 w-12 opacity-50" />
        <Text testID={id("empty-title")} class="text-[13.5px] leading-[20px]">{t("settings.agents.page.empty.title")}</Text>
        <Text testID={id("empty-description")} class="text-[12.5px] leading-[18px] mt-1 opacity-75">{t("settings.agents.page.empty.description")}</Text>
      </View>
    </View>
  );

  return (
    <If when={selectedAgentName()} else={emptyState}>
      <SettingsPageLayout
        testID={props.testID}
        title={isNewAgent() ? t("settings.agents.page.title.new") : selectedAgentName() ?? ""}
        description={isNewAgent() ? t("settings.agents.page.subtitle.new") : t("settings.agents.page.subtitle.edit")}
      >
        <If when={isNewAgent() ? null : storedAt()}>
          {(stored) => <SettingsLegacyFormatNote testID={id("legacy-note")} legacy={stored().legacy} path={stored().path} />}
        </If>
        <If when={!isNewAgent() && storedAt()?.source === "none"}>
          <View testID={id("runtime-note")} class={`mb-4 flex flex-row items-start gap-1.5 ${SETTINGS_HELPER_CLASS}`}>
            <Icon name="information" class="mt-[2.5px] h-3.5 w-3.5 shrink-0 opacity-70" />
            <Text class="min-w-0 flex-1">{t("settings.agents.page.runtimeProvided.note")}</Text>
          </View>
        </If>
        <If when={!formReady() && failedSelection() === selectionKey()}>
          <View testID={id("load-failed")} class="mb-4 flex flex-row items-center gap-3">
            <Text testID={id("load-failed-text")} class="text-[12.5px] leading-[18px] text-status-error">{t("settings.agents.page.state.loadFailed")}</Text>
            <Button
              testID={id("retry")}
              variant="outline"
              size="xs"
              onPress={() => readAttempt.set(readAttempt() + 1)}
              label={t("settings.agents.page.permissionsEditor.actions.retry")}
            />
          </View>
        </If>
        <View
          testID={id("form")}
          disabled={!formReady()}
          accessibilityState={{ disabled: !formReady(), busy: !formReady() }}
        >
          <SettingsSection testID={id("identity")} class="border-t-0 pt-0" title={t("settings.agents.page.section.identityRole")} contentClass="gap-3">
            <If when={isNewAgent()}>
              <SettingsFieldRow settingsItem="agents.name" label={t("settings.agents.page.field.agentName")}>
                <View class="flex flex-row items-center">
                  <Text class="text-[13.5px] leading-[20px] text-muted-foreground me-1">@</Text>
                  <View onFocusOut={requestSave}>
                    <Input
                      testID={id("name")}
                      value={draftName()}
                      onChange={(value) => draftName.set(value)}
                      placeholder={t("settings.agents.page.field.agentNamePlaceholder")}
                      disabled={!formReady()}
                      size="compact"
                      class="h-7 w-40 px-2"
                    />
                  </View>
                </View>
                <Select
                  testID={id("scope")}
                  label={draftScope() === "project" ? t("settings.common.scope.project") : t("settings.common.scope.global")}
                  value={draftScope()}
                  onValueChange={(value) => draftScope.set(value === "project" ? "project" : "user")}
                  disabled={!formReady()}
                  align="end"
                  fitContent
                  triggerClass="w-fit min-w-[100px]"
                  options={[
                    { value: "user", title: t("settings.common.scope.global") },
                    { value: "project", title: t("settings.common.scope.project"), disabled: !(props.projectScopeAvailable ?? Boolean(dir())) },
                  ]}
                  renderOption={(option) => (
                    <View class="flex flex-row items-center gap-2">
                      <Icon name={option.value === "project" ? "folder" : "user-3"} class="h-3.5 w-3.5" />
                      <Text>{option.title}</Text>
                    </View>
                  )}
                />
              </SettingsFieldRow>
            </If>

            <SettingsStackedField label={t("settings.common.field.description")} controlClass="w-full max-w-none">
              <View class="w-full" onFocusOut={requestSave}>
                <Textarea
                  testID={id("description-input")}
                  value={description()}
                  onChange={(value) => description.set(value)}
                  placeholder={runtimeDescription() || t("settings.agents.page.field.descriptionPlaceholder")}
                  accessibilityLabel={t("settings.common.field.description")}
                  disabled={!formReady()}
                  class="w-full min-h-[60px] bg-transparent"
                />
              </View>
            </SettingsStackedField>

            <SettingsStackedField
              settingsItem="agents.mode"
              label={t("settings.agents.page.field.mode")}
              info={t("settings.agents.page.field.modeTooltip")}
            >
              <SettingsChipGroup
                testID={id("mode")}
                accessibilityLabel={t("settings.agents.page.field.mode")}
                value={mode()}
                onChange={(next: Mode) => {
                  mode.set(next);
                  requestSave();
                }}
                options={[
                  { value: "primary", label: t("settings.agents.page.mode.primary"), disabled: !formReady() },
                  { value: "subagent", label: t("settings.agents.page.mode.subagent"), disabled: !formReady() },
                  { value: "all", label: t("settings.agents.page.mode.all"), disabled: !formReady() },
                ]}
              />
            </SettingsStackedField>

            <SettingsStackedField
              settingsItem="agents.color"
              label={t("settings.agents.page.field.color")}
              info={t("settings.agents.page.field.colorTooltip")}
            >
              <SettingsColorField
                testID={id("color")}
                value={color()}
                labels={{
                  empty: t("settings.agents.page.field.colorAutomatic"),
                  swatch: (swatch: string) => t("settings.agents.page.field.colorSwatchAria", { color: swatch }),
                  custom: t("settings.agents.page.field.colorCustomAria"),
                  hex: t("settings.agents.page.field.colorHexAria"),
                }}
                onChange={(next: string) => {
                  color.set(next);
                  requestSave();
                }}
              />
            </SettingsStackedField>
          </SettingsSection>

          <SettingsSection testID={id("model-section")} title={t("settings.agents.page.section.modelParameters")} contentClass="gap-3">
            <SettingsFieldRow settingsItem="agents.model" label={t("settings.agents.page.field.overrideModel")}>
              <ModelSelector
                testID={id("model")}
                disabled={!formReady()}
                directory={dir()}
                providerId={parseModelIdentifier(model())?.providerId ?? ""}
                modelId={parseModelIdentifier(model())?.modelId ?? ""}
                variant={variant()}
                onVariantChange={(value: string | undefined) => {
                  variant.set(value ?? "");
                  requestSave();
                }}
                onChange={(providerId: string, modelId: string) => {
                  model.set(providerId && modelId ? `${providerId}/${modelId}` : "");
                  variant.set("");
                  requestSave();
                }}
              />
            </SettingsFieldRow>

            <If when={showCustomVariant()}>
              <SettingsFieldRow
                label={t("settings.agents.page.field.variant")}
                info={infoLines(t("settings.agents.page.field.variantTooltip"), t("settings.agents.page.field.variantHint"))}
              >
                <Input
                  testID={id("variant")}
                  value={variant()}
                  onChange={(value) => variant.set(value)}
                  onFocus={() => editingCustomVariant.set(true)}
                  onBlur={() => {
                    editingCustomVariant.set(false);
                    requestSave();
                  }}
                  placeholder={t("settings.agents.page.field.variantPlaceholder")}
                  disabled={!formReady()}
                  class="h-8 w-40 rounded-md px-3"
                />
                <If when={variant()}>
                  {clearButton("variant-clear", t("settings.common.actions.clear"), () => {
                    variant.set("");
                    requestSave();
                  })}
                </If>
              </SettingsFieldRow>
            </If>

            <SettingsFieldRow
              settingsItem="agents.temperature"
              label={t("settings.agents.page.field.temperature")}
              info={infoLines(t("settings.agents.page.field.temperatureTooltip"), t("settings.agents.page.field.temperatureRange"))}
            >
              <NumberInput
                testID={id("temperature")}
                value={temperature()}
                fallbackValue={0.7}
                onValueChange={(next) => {
                  temperature.set(next);
                  requestSave();
                }}
                onClear={() => {
                  temperature.set(undefined);
                  requestSave();
                }}
                min={0}
                max={2}
                step={0.1}
                placeholder="—"
                emptyLabel="—"
                label={t("settings.agents.page.field.temperature")}
                disabled={!formReady()}
                inputClass={SETTINGS_NUMBER_INPUT_CLASS}
              />
              <If when={temperature() !== undefined}>
                {clearButton("temperature-clear", t("settings.agents.page.field.clearTemperatureAria"), () => {
                  temperature.set(undefined);
                  requestSave();
                })}
              </If>
            </SettingsFieldRow>

            <SettingsFieldRow
              settingsItem="agents.top-p"
              label={t("settings.agents.page.field.topP")}
              info={infoLines(t("settings.agents.page.field.topPTooltip"), t("settings.agents.page.field.topPRange"))}
            >
              <NumberInput
                testID={id("top-p")}
                value={topP()}
                fallbackValue={0.9}
                onValueChange={(next) => {
                  topP.set(next);
                  requestSave();
                }}
                onClear={() => {
                  topP.set(undefined);
                  requestSave();
                }}
                min={0}
                max={1}
                step={0.1}
                placeholder="—"
                emptyLabel="—"
                label={t("settings.agents.page.field.topP")}
                disabled={!formReady()}
                inputClass={SETTINGS_NUMBER_INPUT_CLASS}
              />
              <If when={topP() !== undefined}>
                {clearButton("top-p-clear", t("settings.agents.page.field.clearTopPAria"), () => {
                  topP.set(undefined);
                  requestSave();
                })}
              </If>
            </SettingsFieldRow>

            <SettingsFieldRow
              settingsItem="agents.steps"
              label={t("settings.agents.page.field.steps")}
              info={t("settings.agents.page.field.stepsTooltip")}
            >
              <NumberInput
                testID={id("steps")}
                value={steps()}
                fallbackValue={20}
                onValueChange={(next) => {
                  steps.set(next);
                  requestSave();
                }}
                onClear={() => {
                  steps.set(undefined);
                  requestSave();
                }}
                min={1}
                max={1000}
                step={1}
                placeholder="—"
                emptyLabel="—"
                label={t("settings.agents.page.field.steps")}
                disabled={!formReady()}
                inputClass={SETTINGS_NUMBER_INPUT_CLASS}
              />
              <If when={steps() !== undefined}>
                {clearButton("steps-clear", t("settings.agents.page.field.clearStepsAria"), () => {
                  steps.set(undefined);
                  requestSave();
                })}
              </If>
            </SettingsFieldRow>
          </SettingsSection>

          <SettingsSection testID={id("system-section")} title={t("settings.agents.page.section.systemPrompt")} settingsItem="agents.system-prompt">
            <View class="w-full" onFocusOut={requestSave}>
              <Textarea
                testID={id("system")}
                value={system()}
                onChange={(value) => system.set(value)}
                placeholder={runtimeSystem() || t("settings.agents.page.field.systemPromptPlaceholder")}
                accessibilityLabel={t("settings.agents.page.section.systemPrompt")}
                disabled={!formReady()}
                fieldHeight={154} fieldMinHeight={120} class="w-full font-mono text-[12.5px] leading-[18px] bg-transparent"
              />
            </View>
          </SettingsSection>
        </View>

        <If when={!isNewAgent() ? selectedAgent() : null}>
          {(agent) => (
            <View>
              <Each of={[editorKey()]}>
                {(key) => (
                  <AgentPermissionsEditor
                    testID={id("permissions")}
                    agent={agent()}
                    registerSave={registerPermissionsSave(key())}
                    takeKeptChange={takeKeptPermissionsChange(key())}
                    requestSave={requestSave}
                    settingsDirectory={dir()} fetchAgentPermissions={props.fetchAgentPermissions}
                    updateAgent={props.updateAgent}
                    loadMcpConfigs={props.loadMcpConfigs}
                    mcpServers={props.mcpServers} mcpStatus={props.mcpStatus}
                  />
                )}
              </Each>
            </View>
          )}
        </If>

        <If when={isNewAgent()}>
          <View testID={id("create-actions")} class="flex flex-row items-center gap-2 pb-8">
            <Button
              testID={id("create")}
              onPress={() => void handleCreate()}
              disabled={isCreating() || !draftName().trim()}
              size="xs"
              class="font-normal"
              label={isCreating() ? t("settings.common.actions.saving") : t("settings.common.actions.create")}
            />
            <Button
              testID={id("cancel")}
              variant="ghost"
              onPress={handleCancelCreate}
              disabled={isCreating()}
              size="xs"
              class="font-normal"
              label={t("settings.common.actions.cancel")}
            />
          </View>
        </If>
      </SettingsPageLayout>
    </If>
  );
}
