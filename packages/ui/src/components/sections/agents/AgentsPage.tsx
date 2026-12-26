import React from 'react';
import { captureDraftGuard } from '@/lib/settings/draft-guard';
import { modelVariantNames } from '@/lib/modelVariants';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumberInput } from '@/components/ui/number-input';
import { ProseTextarea } from '@/components/ui/prose-field';
import { toast } from '@/components/ui';
import { hasSettingsCheckout, useSettingsDirectory } from '@/hooks/useSettingsDirectory';
import { selectAgentsForDirectory, useAgentsStore, type AgentConfig, type AgentEntityEnvelope, type AgentRequest, type AgentRequestBody, type AgentScope, type AgentWithExtras } from '@/stores/useAgentsStore';
import { useShallow } from 'zustand/react/shallow';
import { ModelSelector } from './ModelSelector';
import { SettingsColorField } from '@/components/sections/shared/SettingsColorField';
import { configuredAgentColor } from '@/lib/agentColors';
import { useI18n } from '@/lib/i18n';
import { formatModelSelection, parseModelIdentifier, parseModelSelection } from '@/lib/modelIdentifier';
import { findCatalogModel } from '@/lib/opencode/model';
import { agentLabel } from '@/lib/agentLabel';
import { selectProvidersForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { SettingsPageLayout } from '@/components/sections/shared/SettingsPageLayout';
import {
  useAutosave,
  AUTOSAVE_SAVED,
  AUTOSAVE_UNCHANGED,
  autosaveFailed,
  type AutosaveResult,
} from '@/components/sections/shared/SettingsAutosave';
import {
  SettingsSection,
  SettingsFieldRow,
  SettingsStackedField,
  SettingsChipGroup,
  SETTINGS_NUMBER_INPUT_CLASS,
  SETTINGS_ICON_BUTTON_CLASS,
  SETTINGS_HELPER_CLASS,
} from '@/components/sections/shared/SettingsSection';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Icon } from '@/components/icon/Icon';
import { AgentConfigLoadFailed } from './AgentConfigLoadFailed';
import { AgentPermissionsEditor, type PermissionsSaveHandle } from './AgentPermissionsEditor';
import { sameFields, type AgentFormFields, type Baseline, type FormState } from './agentFormBaseline';
import { useAgentOverride } from './useAgentOverride';
import { SettingsLegacyFormatNote } from '@/components/sections/shared/SettingsLegacyFormatNote';

type AgentVariantProvider = {
  id: string;
  models: Array<{ id: string; modelID: string; variants: Array<{ id: string }> }>;
};

const getVariantOptionsForModel = (
  providers: AgentVariantProvider[],
  modelValue: string,
): string[] => {
  const parsedModel = parseModelIdentifier(modelValue);
  if (!parsedModel) {
    return [];
  }

  const provider = providers.find((item) => item.id === parsedModel.providerId);
  const model = findCatalogModel(provider?.models, parsedModel.modelId);
  return modelVariantNames(model);
};
const storedAgentColor = (stored: string | null | undefined): string => configuredAgentColor(stored)?.toLowerCase() ?? '';

export const AgentsPage: React.FC = () => {
  const { t } = useI18n();
  const {
    selectedAgentName,
    getAgentByName,
    createAgent,
    fetchAgentEntity,
    agentDraft,
    setAgentDraft,
    setSelectedAgent,
  } = useAgentsStore(useShallow((s) => ({
    selectedAgentName: s.selectedAgentName,
    getAgentByName: s.getAgentByName,
    createAgent: s.createAgent,
    fetchAgentEntity: s.fetchAgentEntity,
    agentDraft: s.agentDraft,
    setAgentDraft: s.setAgentDraft,
    setSelectedAgent: s.setSelectedAgent,
  })));

  const settingsDirectory = useSettingsDirectory();
  const providers = useConfigStore((state) => selectProvidersForDirectory(state, settingsDirectory)) as AgentVariantProvider[];
  const agents = useAgentsStore((state) => selectAgentsForDirectory(state, settingsDirectory));
  // SAFETY: the agents store attaches scope, group, path and legacy to every
  // entry it loads (`AgentWithExtras`); the editable fields are read from the
  // stored entry, not from the resolved `AgentInfo`.
  const selectedAgent = (selectedAgentName ? getAgentByName(selectedAgentName, settingsDirectory) : null) as AgentWithExtras | null;
  const isNewAgent = Boolean(agentDraft && agentDraft.name === selectedAgentName && !selectedAgent);
  const runtimeDescription = isNewAgent ? '' : selectedAgent?.description?.trim() ?? '';
  const runtimeSystem = isNewAgent ? '' : selectedAgent?.system?.trim() ?? '';

  const [draftName, setDraftName] = React.useState('');
  const [draftScope, setDraftScope] = React.useState<AgentScope>('user');
  const [description, setDescription] = React.useState('');
  const [mode, setMode] = React.useState<'primary' | 'subagent' | 'all'>('subagent');
  const [model, setModel] = React.useState('');
  const [variant, setVariant] = React.useState('');
  const [editingCustomVariant, setEditingCustomVariant] = React.useState(false);
  const [steps, setSteps] = React.useState<number | undefined>(undefined);
  const [temperature, setTemperature] = React.useState<number | undefined>(undefined);
  const [topP, setTopP] = React.useState<number | undefined>(undefined);
  const [system, setSystem] = React.useState('');
  const [color, setColor] = React.useState('');
  const [isCreating, setIsCreating] = React.useState(false);
  const [storedAt, setStoredAt] = React.useState<{ legacy: boolean; path: string | null; source: AgentEntityEnvelope['source'] } | null>(null);

  const baselinesRef = React.useRef(new Map<string, Baseline>());
  const selectionKey = JSON.stringify([selectedAgentName, settingsDirectory, isNewAgent]);
  const permissionsSavesRef = React.useRef(new Map<string, PermissionsSaveHandle>());
  const leftPermissionsSavesRef = React.useRef(new Map<string, PermissionsSaveHandle[]>());
  const [permissionsRevision, setPermissionsRevision] = React.useState(0);
  const registerPermissionsSave = React.useCallback(
    (handle: PermissionsSaveHandle, mounted: boolean) => {
      const saves = permissionsSavesRef.current;
      const left = leftPermissionsSavesRef.current.get(selectionKey) ?? [];
      if (mounted) {
        saves.set(selectionKey, handle);
        leftPermissionsSavesRef.current.set(selectionKey, left.filter((entry) => entry !== handle));
        return;
      }
      if (saves.get(selectionKey) !== handle) return;
      saves.delete(selectionKey);
      if (handle.change) leftPermissionsSavesRef.current.set(selectionKey, [...left, handle]);
    },
    [selectionKey],
  );
  const takeKeptPermissionsChange = React.useCallback(() => {
    const kept = leftPermissionsSavesRef.current.get(selectionKey) ?? [];
    leftPermissionsSavesRef.current.delete(selectionKey);
    return [...kept].reverse().find((handle) => handle.change !== null)?.change ?? null;
  }, [selectionKey]);
  const selectionRef = React.useRef(selectionKey);
  selectionRef.current = selectionKey;
  const override = useAgentOverride(selectionKey, selectedAgentName?.trim() || null, settingsDirectory, selectedAgent);
  const sentFieldsRef = React.useRef(new Map<string, AgentFormFields>());
  const sentFields = sentFieldsRef.current.get(selectionKey);
  const hydrationsRef = React.useRef(0);
  const hydration = hydrationsRef.current;
  const hydratedSelectionRef = React.useRef<string | null>(null);
  const [hydratedSelection, setHydratedSelection] = React.useState<string | null>(null);
  const [failedSelection, setFailedSelection] = React.useState<string | null>(null);
  const [readAttempt, setReadAttempt] = React.useState(0);
  const formReady = isNewAgent || hydratedSelection === selectionKey;
  const currentFields = { description, mode, model, variant, steps, temperature, topP, system, color };
  const currentFieldsRef = React.useRef(currentFields);
  currentFieldsRef.current = currentFields;

  const variantOptions = React.useMemo(() => getVariantOptionsForModel(providers, model), [model, providers]);
  const showCustomVariant = Boolean(
    editingCustomVariant || (model && variantOptions.length === 0) || (variant && !variantOptions.includes(variant)),
  );

  React.useEffect(() => {
    if (!isNewAgent || !agentDraft) return;
    hydratedSelectionRef.current = null;
    setHydratedSelection(null);
    const parsedModel = parseModelSelection(agentDraft.model);
    const draftNameValue = agentDraft.name || '';
    const draftScopeValue = agentDraft.scope || 'user';
    const descriptionValue = agentDraft.description || '';
    const modeValue = agentDraft.mode || 'subagent';
    const modelValue = parsedModel ? `${parsedModel.providerID}/${parsedModel.modelID}` : '';
    const variantValue = parsedModel?.variant || '';
    const stepsValue = agentDraft.steps ?? undefined;
    const temperatureValue = agentDraft.temperature ?? undefined;
    const topPValue = agentDraft.top_p ?? undefined;
    const systemValue = agentDraft.system || '';
    const colorValue = '';

    setStoredAt(null);
    setDraftName(draftNameValue);
    setDraftScope(draftScopeValue);
    setDescription(descriptionValue);
    setMode(modeValue);
    setModel(modelValue);
    setVariant(variantValue);
    setSteps(stepsValue);
    setTemperature(temperatureValue);
    setTopP(topPValue);
    setSystem(systemValue);
    setColor(colorValue);

    baselinesRef.current.set(selectionRef.current, {
      form: {
        draftName: draftNameValue,
        draftScope: draftScopeValue,
        description: descriptionValue,
        mode: modeValue,
        model: modelValue,
        variant: variantValue,
        steps: stepsValue,
        temperature: temperatureValue,
        topP: topPValue,
        system: systemValue,
        color: colorValue,
      },
      entity: {},
    });
  }, [agentDraft, isNewAgent]);

  React.useEffect(() => {
    if (isNewAgent || !selectedAgentName) return;
    let cancelled = false;
    void (async () => {
      const envelope = await override.read(() => fetchAgentEntity(selectedAgentName, settingsDirectory));
      if (cancelled || selectionRef.current !== selectionKey) return;
      if (!envelope) {
        if (hydratedSelectionRef.current !== selectionKey) setFailedSelection(selectionKey);
        return;
      }
      setFailedSelection(null);
      const entity = envelope.config;
      const shownMode = entity.mode ?? override.inheritedModeOf(envelope);
      if (shownMode === undefined) return;
      const parsedModel = parseModelSelection(entity.model);
      const body = entity.request?.body;
      const next: FormState = {
        draftName: '',
        draftScope: 'user',
        description: entity.description || '',
        mode: shownMode,
        model: parsedModel ? `${parsedModel.providerID}/${parsedModel.modelID}` : '',
        variant: parsedModel?.variant || '',
        steps: entity.steps ?? undefined,
        temperature: body?.temperature,
        topP: body?.top_p,
        system: entity.system || '',
        color: storedAgentColor(entity.color),
      };

      const saved = baselinesRef.current.get(selectionKey)?.form;
      const current = currentFieldsRef.current;
      const held = saved !== undefined && (sentFieldsRef.current.has(selectionKey) || !sameFields(current, saved));
      setStoredAt({ legacy: envelope.legacy === true, path: envelope.path, source: envelope.source });
      if (hydratedSelectionRef.current === selectionKey && held) {
        baselinesRef.current.set(selectionKey, { form: saved, entity });
        return;
      }
      hydratedSelectionRef.current = selectionKey;
      hydrationsRef.current += 1;
      sentFieldsRef.current.delete(selectionKey);
      override.adopt(envelope);

      setDescription(next.description);
      setMode(next.mode);
      setModel(next.model);
      setVariant(next.variant);
      setSteps(next.steps);
      setTemperature(next.temperature);
      setTopP(next.topP);
      setSystem(next.system);
      setColor(next.color);
      baselinesRef.current.set(selectionKey, { form: next, entity });
      setHydratedSelection(selectionKey);
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchAgentEntity, isNewAgent, override, readAttempt, selectedAgentName, settingsDirectory, selectionKey]);

  const buildConfig = React.useCallback((agentName: string, baseline: Baseline | undefined): AgentConfig => {
    const parsedModel = parseModelIdentifier(model.trim());
    const joinedModel = parsedModel
      ? formatModelSelection({
          providerID: parsedModel.providerId,
          modelID: parsedModel.modelId,
          variant: variant.trim() || undefined,
        })
      : null;

    const storedRequest = baseline?.entity.request;
    const body: AgentRequestBody = { ...storedRequest?.body };
    if (temperature === undefined) delete body.temperature;
    else body.temperature = temperature;
    if (topP === undefined) delete body.top_p;
    else body.top_p = topP;

    const headers = storedRequest?.headers;
    const request: AgentRequest = {};
    if (headers && Object.keys(headers).length > 0) request.headers = headers;
    if (Object.keys(body).length > 0) request.body = body;

    const trimmedDescription = description.trim();
    const trimmedSystem = system.trim();
    const config: AgentConfig = {
      name: agentName,
      mode: override.storedMode(mode),
      model: joinedModel,
      steps: steps ?? null,
      system: trimmedSystem || (isNewAgent ? undefined : null),
      request: Object.keys(request).length > 0 ? request : null,
    };
    if (trimmedDescription) config.description = trimmedDescription;
    else if (!isNewAgent) config.description = null;
    if (color !== (baseline?.form.color ?? '') || (sentFields && color !== sentFields.color)) config.color = color || null;
    if (isNewAgent && draftScope) config.scope = draftScope;
    if (isNewAgent && agentDraft?.hidden !== undefined) config.hidden = agentDraft.hidden;
    if (isNewAgent && agentDraft?.permissions?.length) {
      config.permissions = agentDraft.permissions;
    }
    return config;
  }, [agentDraft, color, description, draftScope, isNewAgent, mode, model, override, sentFields, steps, system, temperature, topP, variant]);

  const save = React.useCallback(async (): Promise<AutosaveResult> => {
    const baseline = baselinesRef.current.get(selectionKey);
    const saved = baseline?.form;
    const agentName = selectedAgentName?.trim();
    if (isNewAgent || !agentName) return AUTOSAVE_UNCHANGED;

    const left = leftPermissionsSavesRef.current.get(selectionKey) ?? [];
    leftPermissionsSavesRef.current.delete(selectionKey);
    let permissionsResult = AUTOSAVE_UNCHANGED;
    for (const handle of left) {
      const result = await handle.save();
      if (permissionsResult.ok && (!result.ok || result.changed)) permissionsResult = result;
    }
    const mounted = permissionsSavesRef.current.get(selectionKey);
    const mountedResult = mounted ? await mounted.save() : AUTOSAVE_UNCHANGED;
    if (mounted && permissionsResult.ok && permissionsResult.changed && mountedResult.ok && !mountedResult.changed) {
      setPermissionsRevision((revision) => revision + 1);
    }
    if (permissionsResult.ok && (!mountedResult.ok || mountedResult.changed)) permissionsResult = mountedResult;
    if (!saved || hydratedSelection !== selectionKey) return permissionsResult;

    const fields = { description, mode, model, variant, steps, temperature, topP, system, color };
    if (sameFields(fields, saved) && (!sentFields || sameFields(fields, sentFields))) return permissionsResult;
    if (!permissionsResult.ok) return permissionsResult;

    const config = buildConfig(agentName, baseline);
    sentFieldsRef.current.set(selectionKey, fields);
    const result = await override.write(config).finally(() => sentFieldsRef.current.delete(selectionKey));
    const outcome = result.ok ? AUTOSAVE_SAVED : autosaveFailed(t('settings.agents.page.toast.updateFailed'));
    const onScreen = selectionRef.current === selectionKey;
    const formReplaced = onScreen && hydration !== hydrationsRef.current;
    if (result.conflict && onScreen) hydratedSelectionRef.current = null;
    if (formReplaced || (result.conflict && onScreen)) setReadAttempt((attempt) => attempt + 1);
    if (!result.ok && !result.written) return outcome;
    const current = baselinesRef.current.get(selectionKey);
    if (!current || formReplaced) return outcome;

    baselinesRef.current.set(selectionKey, {
      entity: {
        ...current.entity,
        model: config.model,
        system: config.system ?? undefined,
        steps: config.steps,
        request: config.request ?? undefined,
      },
      form: { ...saved, ...fields },
    });
    return outcome;
  }, [
    buildConfig,
    color,
    description,
    hydratedSelection,
    hydration,
    isNewAgent,
    mode,
    model,
    override,
    selectedAgentName,
    selectionKey,
    sentFields,
    steps,
    system,
    t,
    temperature,
    topP,
    variant,
  ]);

  const autosave = useAutosave(save, selectionKey);
  const { requestSave } = autosave;

  const handleCreate = async () => {
    const agentName = draftName.trim().replace(/\s+/g, '-');
    if (!agentName) {
      toast.error(t('settings.agents.sidebar.toast.agentNameRequired'));
      return;
    }
    if (agents.some((a) => a.name === agentName)) {
      toast.error(t('settings.agents.sidebar.toast.agentExists'));
      return;
    }

    setIsCreating(true);
    const { runtimeActive, draftActive } = captureDraftGuard(agentDraft, () => useAgentsStore.getState().agentDraft);
    try {
      const result = await createAgent(buildConfig(agentName, baselinesRef.current.get(selectionKey)), settingsDirectory);
      if (!draftActive()) return;
      if (result.ok) {
        setAgentDraft(null);
        if (useAgentsStore.getState().selectedAgentName === selectedAgentName) setSelectedAgent(agentName);
        toast.success(t('settings.agents.page.toast.created'));
      } else {
        toast.error(t('settings.agents.page.toast.createFailed'));
      }
    } catch (error) {
      if (!runtimeActive()) return;
      console.error('Error creating agent:', error);
      const message = error instanceof Error && error.message ? error.message : t('settings.agents.page.toast.saveUnexpectedError');
      toast.error(message);
    } finally {
      setIsCreating(false);
    }
  };

  const handleCancelCreate = () => {
    setAgentDraft(null);
    setSelectedAgent(null);
  };

  if (!selectedAgentName) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center text-muted-foreground">
          <Icon name="robot-2" className="mx-auto mb-3 h-12 w-12 opacity-50" />
          <p className="typography-ui-label">{t('settings.agents.page.empty.title')}</p>
          <p className="typography-meta mt-1 opacity-75">{t('settings.agents.page.empty.description')}</p>
        </div>
      </div>
    );
  }

  return (
    <SettingsPageLayout
      title={isNewAgent ? t('settings.agents.page.title.new') : selectedAgent ? agentLabel(selectedAgent, t) : selectedAgentName}
      description={isNewAgent ? t('settings.agents.page.subtitle.new') : t('settings.agents.page.subtitle.edit')}
      onBlurCapture={autosave.onBlurCapture}
    >
      {!isNewAgent && storedAt && (
        <SettingsLegacyFormatNote legacy={storedAt.legacy} path={storedAt.path} />
      )}
      {!isNewAgent && storedAt?.source === 'none' && (
        <p className={`mb-4 flex items-start gap-1.5 ${SETTINGS_HELPER_CLASS}`}>
          <Icon name="information" className="mt-[0.2em] h-3.5 w-3.5 shrink-0 opacity-70" />
          <span>{t('settings.agents.page.runtimeProvided.note')}</span>
        </p>
      )}
      {!formReady && failedSelection === selectionKey && <AgentConfigLoadFailed onRetry={() => setReadAttempt((attempt) => attempt + 1)} />}
      <fieldset disabled={!formReady} aria-busy={!formReady} className="contents [&>section:first-of-type]:border-t-0 [&>section:first-of-type]:pt-0">
      <SettingsSection
        title={t('settings.agents.page.section.identityRole')}
        contentClassName="space-y-3"
      >
        {isNewAgent && (
          <SettingsFieldRow
            settingsItem="agents.name"
            label={t('settings.agents.page.field.agentName')}
          >
            <div className="flex items-center">
              <span className="typography-ui-label text-muted-foreground me-1">@</span>
              <Input
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder={t('settings.agents.page.field.agentNamePlaceholder')}
                className="h-7 w-40 px-2"
              />
            </div>
            <Select value={draftScope} onValueChange={(v) => setDraftScope(v as AgentScope)}>
              <SelectTrigger className="w-fit min-w-[100px]">
                <SelectValue>
                  {draftScope === 'project' ? t('settings.common.scope.project') : t('settings.common.scope.global')}
                </SelectValue>
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="user">
                  <div className="flex items-center gap-2">
                    <Icon name="user-3" className="h-3.5 w-3.5" />
                    <span>{t('settings.common.scope.global')}</span>
                  </div>
                </SelectItem>
                <SelectItem value="project" disabled={!hasSettingsCheckout(settingsDirectory)}>
                  <div className="flex items-center gap-2">
                    <Icon name="folder" className="h-3.5 w-3.5" />
                    <span>{t('settings.common.scope.project')}</span>
                  </div>
                </SelectItem>
              </SelectContent>
            </Select>
          </SettingsFieldRow>
        )}

        <SettingsStackedField
          label={t('settings.common.field.description')}
          controlClassName="w-full max-w-none"
        >
          <ProseTextarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={runtimeDescription || t('settings.agents.page.field.descriptionPlaceholder')}
            rows={2}
            className="w-full resize-none min-h-[60px] bg-transparent"
          />
        </SettingsStackedField>

        <SettingsStackedField
          settingsItem="agents.mode"
          label={t('settings.agents.page.field.mode')}
          info={t('settings.agents.page.field.modeTooltip')}
        >
          <SettingsChipGroup
            aria-label={t('settings.agents.page.field.mode')}
            value={mode}
            onChange={(next) => {
              setMode(next);
              requestSave();
            }}
            options={[
              { value: 'primary', label: t('settings.agents.page.mode.primary') },
              { value: 'subagent', label: t('settings.agents.page.mode.subagent') },
              { value: 'all', label: t('settings.agents.page.mode.all') },
            ]}
          />
        </SettingsStackedField>

        <SettingsStackedField
          settingsItem="agents.color"
          label={t('settings.agents.page.field.color')}
          info={t('settings.agents.page.field.colorTooltip')}
        >
          <SettingsColorField
            value={color}
            labels={{
              empty: t('settings.agents.page.field.colorAutomatic'),
              swatch: (swatch) => t('settings.agents.page.field.colorSwatchAria', { color: swatch }),
              custom: t('settings.agents.page.field.colorCustomAria'),
              hex: t('settings.agents.page.field.colorHexAria'),
            }}
            onChange={(next) => {
              setColor(next);
              requestSave();
            }}
          />
        </SettingsStackedField>
      </SettingsSection>

      <SettingsSection
        title={t('settings.agents.page.section.modelParameters')}
        contentClassName="space-y-3"
      >
        <SettingsFieldRow
          settingsItem="agents.model"
          label={t('settings.agents.page.field.overrideModel')}
        >
          <ModelSelector
            disabled={!formReady}
            directory={settingsDirectory}
            providerId={parseModelIdentifier(model)?.providerId ?? ''}
            modelId={parseModelIdentifier(model)?.modelId ?? ''}
            variant={variant}
            onVariantChange={(value) => {
              setVariant(value ?? '');
              requestSave();
            }}
            onChange={(providerId: string, modelId: string) => {
              if (providerId && modelId) {
                setModel(`${providerId}/${modelId}`);
              } else {
                setModel('');
              }
              setVariant('');
              requestSave();
            }}
          />
        </SettingsFieldRow>

        {showCustomVariant && <SettingsFieldRow
          label={t('settings.agents.page.field.variant')}
          info={(
            <div className="space-y-1">
              <p>{t('settings.agents.page.field.variantTooltip')}</p>
              <p>{t('settings.agents.page.field.variantHint')}</p>
            </div>
          )}
        >
          <Input
            value={variant}
            onChange={(event) => setVariant(event.target.value)}
            onFocus={() => setEditingCustomVariant(true)}
            onBlur={() => {
              setEditingCustomVariant(false);
              requestSave();
            }}
            placeholder={t('settings.agents.page.field.variantPlaceholder')}
            className="h-8 w-40 rounded-md px-3"
          />
          {variant && (
            <Button
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => {
                setVariant('');
                requestSave();
              }}
              className={SETTINGS_ICON_BUTTON_CLASS}
              aria-label={t('settings.common.actions.clear')}
              title={t('settings.common.actions.clear')}
            >
              <Icon name="close" className="h-3.5 w-3.5" />
            </Button>
          )}
        </SettingsFieldRow>}

        <SettingsFieldRow
          settingsItem="agents.temperature"
          label={t('settings.agents.page.field.temperature')}
          info={(
            <div className="space-y-1">
              <p>{t('settings.agents.page.field.temperatureTooltip')}</p>
              <p>{t('settings.agents.page.field.temperatureRange')}</p>
            </div>
          )}
        >
          <NumberInput
            value={temperature}
            fallbackValue={0.7}
            onValueChange={(next) => { setTemperature(next); requestSave(); }}
            onClear={() => {
              setTemperature(undefined);
              requestSave();
            }}
            min={0}
            max={2}
            step={0.1}
            inputMode="decimal"
            placeholder="—"
            emptyLabel="—"
            className={SETTINGS_NUMBER_INPUT_CLASS}
          />
          {temperature !== undefined && (
            <Button
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => {
                setTemperature(undefined);
                requestSave();
              }}
              className={SETTINGS_ICON_BUTTON_CLASS}
              aria-label={t('settings.agents.page.field.clearTemperatureAria')}
              title={t('settings.common.actions.clear')}
            >
              <Icon name="close" className="h-3.5 w-3.5" />
            </Button>
          )}
        </SettingsFieldRow>

        <SettingsFieldRow
          settingsItem="agents.top-p"
          label={t('settings.agents.page.field.topP')}
          info={(
            <div className="space-y-1">
              <p>{t('settings.agents.page.field.topPTooltip')}</p>
              <p>{t('settings.agents.page.field.topPRange')}</p>
            </div>
          )}
        >
          <NumberInput
            value={topP}
            fallbackValue={0.9}
            onValueChange={(next) => { setTopP(next); requestSave(); }}
            onClear={() => {
              setTopP(undefined);
              requestSave();
            }}
            min={0}
            max={1}
            step={0.1}
            inputMode="decimal"
            placeholder="—"
            emptyLabel="—"
            className={SETTINGS_NUMBER_INPUT_CLASS}
          />
          {topP !== undefined && (
            <Button
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => {
                setTopP(undefined);
                requestSave();
              }}
              className={SETTINGS_ICON_BUTTON_CLASS}
              aria-label={t('settings.agents.page.field.clearTopPAria')}
              title={t('settings.common.actions.clear')}
            >
              <Icon name="close" className="h-3.5 w-3.5" />
            </Button>
          )}
        </SettingsFieldRow>

        <SettingsFieldRow
          settingsItem="agents.steps"
          label={t('settings.agents.page.field.steps')}
          info={t('settings.agents.page.field.stepsTooltip')}
        >
          <NumberInput
            value={steps}
            fallbackValue={20}
            onValueChange={(next) => { setSteps(next); requestSave(); }}
            onClear={() => {
              setSteps(undefined);
              requestSave();
            }}
            min={1}
            max={1000}
            step={1}
            inputMode="numeric"
            placeholder="—"
            emptyLabel="—"
            className={SETTINGS_NUMBER_INPUT_CLASS}
          />
          {steps !== undefined && (
            <Button
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => {
                setSteps(undefined);
                requestSave();
              }}
              className={SETTINGS_ICON_BUTTON_CLASS}
              aria-label={t('settings.agents.page.field.clearStepsAria')}
              title={t('settings.common.actions.clear')}
            >
              <Icon name="close" className="h-3.5 w-3.5" />
            </Button>
          )}
        </SettingsFieldRow>
      </SettingsSection>

      <SettingsSection
        title={t('settings.agents.page.section.systemPrompt')}
        settingsItem="agents.system-prompt"
      >
        <ProseTextarea
          value={system}
          onChange={(e) => setSystem(e.target.value)}
          placeholder={runtimeSystem || t('settings.agents.page.field.systemPromptPlaceholder')}
          rows={8}
          className="w-full font-mono typography-meta min-h-[120px] max-h-[60vh] bg-transparent"
        />
      </SettingsSection>
      </fieldset>

      {!isNewAgent && selectedAgent && (
        <div className="contents">
          <AgentPermissionsEditor
            key={`${selectionKey}#${permissionsRevision}`}
            agent={selectedAgent}
            writeAgent={override.write}
            registerSave={registerPermissionsSave}
            takeKeptChange={takeKeptPermissionsChange}
            requestSave={requestSave}
          />
        </div>
      )}

      {isNewAgent && (
        <div className="flex items-center gap-2 pb-8">
          <Button
            onClick={() => void handleCreate()}
            disabled={isCreating || !draftName.trim()}
            size="xs"
            className="!font-normal"
          >
            {isCreating ? t('settings.common.actions.saving') : t('settings.common.actions.create')}
          </Button>
          <Button
            variant="ghost"
            onClick={handleCancelCreate}
            disabled={isCreating}
            size="xs"
            className="!font-normal"
          >
            {t('settings.common.actions.cancel')}
          </Button>
        </div>
      )}
    </SettingsPageLayout>
  );
};
