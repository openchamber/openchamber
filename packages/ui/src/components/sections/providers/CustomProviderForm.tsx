import React from 'react';
import { nodeIdOfLocation } from '@/lib/locations/location';
import {
  SettingsSection,
  SettingsStackedField,
  SETTINGS_FIELDS_STACK_CLASS,
  SETTINGS_FIELD_LABEL_CLASS,
  SETTINGS_HELPER_CLASS,
  SETTINGS_ICON_BUTTON_CLASS,
  SETTINGS_CONTROL_CLUSTER_CLASS,
  SETTINGS_SECTION_TITLE_CLASS,
} from '@/components/sections/shared/SettingsSection';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
import { providerLogoSources } from '@/hooks/useProviderLogo';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { BusyButton } from '@/components/sections/BusyButton';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { CUSTOM_PROVIDER_ICONS } from '@/lib/customProviderIcons';
import { providerLogoUploadSupported } from '@/lib/customProviderLogos';
import { useUIStore } from '@/stores/useUIStore';
import { ProviderLogoImageControl } from './ProviderLogoImageControl';
import { cn } from '@/lib/utils';
import {
  EMPTY_CLIENT_CERTIFICATE,
  createEmptyCustomProviderForm,
  createHeaderRow,
  createModelRow,
  modelDiscoveryErrorSchema,
  modelDiscoveryResponseSchema,
  modelRowFromDiscovery,
  storedClientCertificateOf,
  validateCustomProvider,
  withPickedProtocol,
  type ClientCertificateFields,
  type DiscoveredModel,
  type CustomProviderFormState,
  type CustomProviderPersistPlan,
  type FieldErrors,
  type HeaderFieldErrors,
  type ModelFieldErrors,
  type CustomProviderCreateScope,
} from './custom-provider-form';
import { CanonicalProviderPicker } from './CanonicalProviderPicker';
import { providerCreationAttempt } from './provider-creation-attempt';
import { CustomProviderModelDiscovery } from './CustomProviderModelDiscovery';
import { ProviderDiscoveryMode } from './ProviderDiscoveryMode';
import { hasSettingsCheckout } from '@/hooks/useSettingsDirectory';
import { useProviderDiscovery } from '@/hooks/useProviderDiscovery';
import type { ConnectableProvider } from './connectableProviders';
import { CustomProviderModelRow, type ModelCapabilityList, type ModelTextField } from './CustomProviderModelRow';

const hasClientCertificate = (form: CustomProviderFormState | undefined): boolean => (
  Boolean(form?.tls && (form.tls.cert.trim() || form.tls.key.trim() || form.tls.passphrase.trim()))
);

export type CatalogProviders = ConnectableProvider[] | 'loading' | 'failed';

type CustomProviderFormProps = {
  directory?: string | null;
  existingProviderIDs: ReadonlySet<string>;
  catalogProviders: CatalogProviders;
  busy?: boolean;
  mode?: 'create' | 'edit';
  initialValues?: CustomProviderFormState;
  allowExistingAuth?: boolean;
  authFailureHint?: string | null;
  savedKeyWithheld?: boolean;
  onSubmit: (plan: CustomProviderPersistPlan, onConfigWritten: (confirmed: boolean) => void, createScope: CustomProviderCreateScope) => void | Promise<void>;
  onCancel?: () => void;
  onDisconnect?: () => void | Promise<void>;
  onOpenSavedProvider?: (id: string) => void;
};

export const CustomProviderForm: React.FC<CustomProviderFormProps> = ({
  directory,
  existingProviderIDs,
  catalogProviders,
  busy = false,
  mode = 'create',
  initialValues,
  allowExistingAuth = false,
  authFailureHint = null,
  savedKeyWithheld = false,
  onSubmit,
  onCancel,
  onDisconnect,
  onOpenSavedProvider,
}) => {
  const { t } = useI18n();
  const isEdit = mode === 'edit';
  const remote = Boolean(nodeIdOfLocation(directory));
  const canSaveToProject = !remote && hasSettingsCheckout(directory ?? null);
  const [createScope, setCreateScope] = React.useState<CustomProviderCreateScope>('user');
  const [writtenID, setWrittenID] = React.useState<string | null>(null);
  const projectName = canSaveToProject ? directory?.split(/[\\/]/).filter(Boolean).at(-1) : undefined;
  const projectScopeLabel = [t('settings.common.scope.project'), projectName].filter(Boolean).join(' · ');
  const [form, setForm] = React.useState<CustomProviderFormState>(
    () => initialValues ?? createEmptyCustomProviderForm(),
  );
  const supportsDiscovery = useProviderDiscovery(directory ?? null, form.providerID);
  const discovery = supportsDiscovery && !isEdit && form.discovery === undefined
    ? { format: 'openai' as const } : supportsDiscovery || isEdit ? form.discovery : undefined;
  const [placeholderRow, setPlaceholderRow] = React.useState(() => isEdit ? undefined : form.models[0]?.row);
  const automaticPlaceholder = Boolean(discovery && placeholderRow && form.models.length === 1
    && form.models[0].row === placeholderRow && !form.models[0].id && !form.models[0].name);
  const [err, setErr] = React.useState<FieldErrors>({});
  const unsupportedReference = remote && [form.apiKey, ...form.headers.flatMap(({ key, value }) => [key, value])].some((field) => /\{(?:env|file):/i.test(field));
  const [modelErrors, setModelErrors] = React.useState<ModelFieldErrors[]>([]);
  const [headerErrors, setHeaderErrors] = React.useState<HeaderFieldErrors[]>([]);
  const [discovering, setDiscovering] = React.useState(false);
  const [discoveryError, setDiscoveryError] = React.useState<string | null>(null);
  const [discoveredModels, setDiscoveredModels] = React.useState<DiscoveredModel[] | null>(null);
  const [expandedRows, setExpandedRows] = React.useState<Set<string>>(() => (
    new Set(initialValues ? [] : form.models.map((model) => model.row))
  ));
  const [certificateOpen, setCertificateOpen] = React.useState(() => hasClientCertificate(initialValues));
  const logoProviderId = form.providerID.trim() || 'custom';
  const savedId = form.providerID.trim();
  const canOpenSaved = remote && directory && existingProviderIDs.has(savedId) && providerCreationAttempt(directory, savedId).pending();
  const { localLogoSrc, remoteLogoSrc } = providerLogoSources(logoProviderId);
  const storedLogo = useUIStore((state) => !remote && state.customProviderLogos[logoProviderId]);
  const pickedLogoFile = form.logo instanceof File ? form.logo : null;
  const [pickedLogoUrl, setPickedLogoUrl] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!pickedLogoFile) {
      setPickedLogoUrl(null);
      return;
    }
    const url = URL.createObjectURL(pickedLogoFile);
    setPickedLogoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [pickedLogoFile]);

  const inheritedCanonical = form.inheritedCanonical;
  const editedProviderID = form.providerID.trim();
  const canonicalOptions = React.useMemo(() => {
    const listed = Array.isArray(catalogProviders) ? catalogProviders.filter((provider) => provider.id !== editedProviderID) : [];
    const saved = form.canonical;
    return saved && !listed.some((provider) => provider.id === saved) ? [{ id: saved, name: saved }, ...listed] : listed;
  }, [catalogProviders, editedProviderID, form.canonical]);
  const canonicalNote = inheritedCanonical
    ? t('settings.providers.page.custom.field.canonical.inherited', {
      provider: (Array.isArray(catalogProviders) && catalogProviders.find((provider) => provider.id === inheritedCanonical.provider)?.name) || inheritedCanonical.provider,
      path: inheritedCanonical.path,
    })
    : catalogProviders === 'failed' ? t('settings.providers.page.custom.field.canonical.unavailable') : undefined;

  const setField = (key: keyof Pick<CustomProviderFormState, 'providerID' | 'name' | 'baseURL' | 'apiKey'>, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErr((prev) => ({ ...prev, [key]: undefined }));
  };

  const setTls = (key: keyof ClientCertificateFields, value: string) => {
    setForm((prev) => ({ ...prev, tls: { ...(prev.tls ?? EMPTY_CLIENT_CERTIFICATE), [key]: value } }));
    setErr((prev) => ({ ...prev, tlsCert: undefined, tlsKey: undefined }));
  };

  const setModel = (index: number, key: ModelTextField, value: string) => {
    setForm((prev) => ({
      ...prev,
      models: prev.models.map((row, rowIndex) => (
        rowIndex === index ? { ...row, [key]: value, metadataSource: 'manual' } : row
      )),
    }));
    setModelErrors((prev) => {
      const next = [...prev];
      next[index] = { ...(next[index] ?? {}), [key]: undefined };
      return next;
    });
  };

  const setHeader = (index: number, key: 'key' | 'value', value: string) => {
    setForm((prev) => ({
      ...prev,
      headers: prev.headers.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row)),
    }));
    setHeaderErrors((prev) => {
      const next = [...prev];
      next[index] = { ...(next[index] ?? {}), [key]: undefined };
      return next;
    });
  };

  const discoverModels = async () => {
    setDiscovering(true);
    setDiscoveryError(null);
    try {
      const headers = Object.fromEntries(form.headers
        .map((header) => [header.key.trim(), header.value.trim()] as const)
        .filter(([key, value]) => key && value));
      const response = await runtimeFetch(nodeIdOfLocation(directory) ? '/api/provider/discover-models/machine' : '/api/provider/discover-models', {
        query: directory ? { directory } : { machineOnly: '1' },
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerID: isEdit ? form.providerID : undefined,
          baseURL: form.baseURL,
          apiKey: form.apiKey,
          headers,
          tls: storedClientCertificateOf(form.tls),
          enrich: true,
          metadataProviderID: form.providerID,
        }),
      });
      const payload: unknown = await response.json().catch(() => null);
      const parsed = modelDiscoveryResponseSchema.safeParse(payload);
      if (!response.ok || !parsed.success) {
        throw new Error(modelDiscoveryErrorSchema.safeParse(payload).data?.error
          || t('settings.providers.page.custom.discovery.failed'));
      }
      setDiscoveredModels(parsed.data.models);
    } catch (error) {
      setDiscoveryError(error instanceof Error ? error.message : t('settings.providers.page.custom.discovery.failed'));
    } finally {
      setDiscovering(false);
    }
  };

  const addDiscoveredModels = (selected: DiscoveredModel[]) => {
    setForm((previous) => {
      const existing = new Set(previous.models.map((model) => model.id.trim()).filter(Boolean));
      const added = selected.filter((model) => !existing.has(model.id)).map(modelRowFromDiscovery);
      const kept = previous.models.filter((model) => model.id.trim() || model.name.trim());
      return { ...previous, models: [...kept, ...added] };
    });
    setModelErrors([]);
    setDiscoveredModels(null);
  };

  const toggleRow = (row: string) => setExpandedRows((previous) => {
    const next = new Set(previous);
    if (next.has(row)) next.delete(row);
    else next.add(row);
    return next;
  });

  const toggleCapability = (index: number, target: ModelCapabilityList, capability: string) => {
    setForm((previous) => ({
      ...previous,
      models: previous.models.map((model, rowIndex) => {
        if (rowIndex !== index) return model;
        const values = model[target];
        const next = values.includes(capability) ? values.filter((value) => value !== capability) : [...values, capability];
        const field = target === 'inputCapabilities' ? 'input' : 'output';
        return { ...model, [target]: next, capabilitiesKnown: { ...model.capabilitiesKnown, [field]: true }, metadataSource: 'manual' };
      }),
    }));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || unsupportedReference) {
      return;
    }

    const output = validateCustomProvider({
      form: { ...form, discovery: isEdit ? discovery : discovery ?? undefined, models: automaticPlaceholder ? [] : form.models },
      t,
      existingProviderIDs,
      editingProviderID: isEdit || writtenID === form.providerID.trim() || (remote && directory && providerCreationAttempt(directory, form.providerID.trim()).pending()) ? form.providerID.trim() : undefined,
      allowExistingAuth: isEdit && allowExistingAuth,
    });
    setErr(output.err);
    setModelErrors(output.models);
    setHeaderErrors(output.headers);
    if (output.err.tlsCert || output.err.tlsKey) setCertificateOpen(true);
    const rowsWithErrors = form.models
      .filter((_, index) => Object.values(output.models[index] ?? {}).some(Boolean))
      .map((model) => model.row);
    if (rowsWithErrors.length > 0) {
      setExpandedRows((previous) => new Set([...previous, ...rowsWithErrors]));
    }
    if (!output.result) {
      return;
    }
    const writtenIDs = new Map(form.models.map((model) => [model.row, model.id.trim()]));
    await onSubmit(output.result, (confirmed) => {
      setWrittenID(output.result?.providerID ?? null);
      if (!confirmed) return;
      setForm((previous) => ({
        ...previous,
        models: previous.models.map((model) => ({ ...model, savedID: writtenIDs.get(model.row) ?? model.savedID })),
      }));
    }, createScope);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-0">
      <SettingsSection
        title={isEdit ? t('settings.providers.page.custom.editTitle') : t('settings.providers.page.custom.title')}
        settingsItem="providers.custom"
        contentClassName={SETTINGS_FIELDS_STACK_CLASS}
      >
        <p className={SETTINGS_HELPER_CLASS}>{t('settings.providers.page.custom.description')}</p>
        {canOpenSaved && onOpenSavedProvider && (
          <Button type="button" size="sm" variant="outline" onClick={() => onOpenSavedProvider(savedId)}>
            {t('settings.sourceControl.actions.openProvider', { provider: savedId })}
          </Button>
        )}

        {authFailureHint ? (
          <p className="typography-meta text-[var(--status-warning)]" role="status">
            {authFailureHint}
          </p>
        ) : null}

        <SettingsStackedField
          label={t('settings.providers.page.custom.field.providerID.label')}
          info={t('settings.providers.page.custom.field.providerID.info')}
        >
          <Input
            value={form.providerID}
            onChange={(event) => setField('providerID', event.target.value)}
            placeholder={t('settings.providers.page.custom.field.providerID.placeholder')}
            className="font-mono text-xs"
            autoFocus={!isEdit}
            disabled={isEdit || busy}
            aria-invalid={Boolean(err.providerID)}
            aria-label={t('settings.providers.page.custom.field.providerID.label')}
          />
          {err.providerID ? <p className="mt-1 typography-meta text-[var(--status-error)]">{err.providerID}</p> : null}
        </SettingsStackedField>

        {!isEdit ? (
          <SettingsStackedField
            label={t('settings.providers.page.custom.field.scope.label')}
            info={t('settings.providers.page.custom.field.scope.info')}
          >
            <div className="w-full min-w-0">
              <Select
                value={createScope}
                onValueChange={(value) => setCreateScope(value === 'project' ? 'project' : 'user')}
                disabled={busy || writtenID !== null}
              >
                <SelectTrigger aria-label={t('settings.providers.page.custom.field.scope.label')} className="w-full">
                  <SelectValue>
                    {createScope === 'project' ? projectScopeLabel : t('settings.common.scope.global')}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="user">{t('settings.common.scope.global')}</SelectItem>
                  <SelectItem value="project" disabled={!canSaveToProject}>{projectScopeLabel}</SelectItem>
                </SelectContent>
              </Select>
              {createScope === 'project' ? (
                <p className={cn('mt-1', SETTINGS_HELPER_CLASS)}>{t('settings.providers.page.custom.field.scope.projectNote')}</p>
              ) : null}
            </div>
          </SettingsStackedField>
        ) : null}

        <SettingsStackedField
          label={t('settings.providers.page.custom.field.protocol.label')}
          info={t('settings.providers.page.custom.field.protocol.info')}
        >
          <Select
            value={form.protocol}
            onValueChange={(protocol) => setForm((prev) => withPickedProtocol(prev, protocol))}
            disabled={busy}
          >
            <SelectTrigger aria-label={t('settings.providers.page.custom.field.protocol.label')} className="w-full">
              <SelectValue>
                {form.protocol === 'openai-responses'
                  ? t('settings.providers.page.custom.field.protocol.openaiResponses')
                  : form.protocol === 'anthropic-messages'
                    ? t('settings.providers.page.custom.field.protocol.anthropicMessages')
                    : t('settings.providers.page.custom.field.protocol.openaiChat')}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="openai-chat">{t('settings.providers.page.custom.field.protocol.openaiChat')}</SelectItem>
              <SelectItem value="openai-responses">{t('settings.providers.page.custom.field.protocol.openaiResponses')}</SelectItem>
              <SelectItem value="anthropic-messages">{t('settings.providers.page.custom.field.protocol.anthropicMessages')}</SelectItem>
            </SelectContent>
          </Select>
        </SettingsStackedField>

        <SettingsStackedField
          label={t('settings.providers.page.custom.field.name.label')}
          info={t('settings.providers.page.custom.field.name.info')}
        >
          <Input
            value={form.name}
            onChange={(event) => setField('name', event.target.value)}
            placeholder={t('settings.providers.page.custom.field.name.placeholder')}
            aria-invalid={Boolean(err.name)}
            aria-label={t('settings.providers.page.custom.field.name.label')}
          />
          {err.name ? <p className="mt-1 typography-meta text-[var(--status-error)]">{err.name}</p> : null}
        </SettingsStackedField>

        <SettingsStackedField
          label={t('settings.providers.page.custom.field.icon.label')}
          info={t('settings.providers.page.custom.field.icon.info')}
        >
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('settings.providers.page.custom.field.icon.label')}>
            <Button
              type="button"
              variant="chip"
              size="icon"
                            aria-label={t('settings.providers.page.custom.field.icon.option.default')}
              title={t('settings.providers.page.custom.field.icon.option.default')}
              aria-pressed={form.icon === null}
              onClick={() => setForm((previous) => ({ ...previous, icon: null }))}
            >
              {!remote && (localLogoSrc || remoteLogoSrc)
                ? <ProviderLogo providerId={logoProviderId} className="size-4" ignoreCustomIcon />
                : <Icon name="checkbox-blank-circle" className="size-4 text-muted-foreground" />}
            </Button>
            {CUSTOM_PROVIDER_ICONS.map((entry) => (
              <Button
                key={entry.id}
                type="button"
                variant="chip"
                size="icon"
                                aria-label={t(`settings.providers.page.custom.field.icon.option.${entry.id}`)}
                title={t(`settings.providers.page.custom.field.icon.option.${entry.id}`)}
                aria-pressed={form.icon === entry.id}
                onClick={() => setForm((previous) => ({ ...previous, icon: entry.id }))}
              >
                <Icon name={entry.icon} className="size-4" />
              </Button>
            ))}
          </div>
        </SettingsStackedField>

        {providerLogoUploadSupported() ? (
          <SettingsStackedField
            label={t('settings.providers.page.logo.title')}
            info={t('settings.providers.page.logo.info')}
            settingsItem="providers.logo"
          >
            <ProviderLogoImageControl
              preview={pickedLogoUrl
                ? <img src={pickedLogoUrl} alt="" className="size-5 object-contain" />
                : form.logo === null && storedLogo ? <ProviderLogo providerId={logoProviderId} alt="" className="size-5" /> : null}
              busy={busy}
              onPick={(file) => setForm((previous) => ({ ...previous, logo: file }))}
              onRemove={() => setForm((previous) => ({ ...previous, logo: 'removed' }))}
            />
          </SettingsStackedField>
        ) : null}

        <SettingsStackedField
          label={t('settings.providers.page.custom.field.baseURL.label')}
          info={t('settings.providers.page.custom.field.baseURL.info')}
        >
          <Input
            value={form.baseURL}
            onChange={(event) => setField('baseURL', event.target.value)}
            placeholder={t('settings.providers.page.custom.field.baseURL.placeholder')}
            className="font-mono text-xs"
            aria-invalid={Boolean(err.baseURL)}
            aria-label={t('settings.providers.page.custom.field.baseURL.label')}
          />
          {err.baseURL ? <p className="mt-1 typography-meta text-[var(--status-error)]">{err.baseURL}</p> : null}
        </SettingsStackedField>

        <SettingsStackedField
          label={t('settings.providers.page.custom.field.apiKey.label')}
          info={
            remote ? t('settings.providers.page.custom.remoteCredentials') : isEdit && allowExistingAuth
              ? t('settings.providers.page.custom.field.apiKey.editInfo')
              : t('settings.providers.page.custom.field.apiKey.info')
          }
        >
          <Input
            type="password"
            value={form.apiKey}
            onChange={(event) => setField('apiKey', event.target.value)}
            placeholder={
              remote ? 'sk-…' : isEdit && allowExistingAuth
                ? t('settings.providers.page.custom.field.apiKey.editPlaceholder')
                : t('settings.providers.page.custom.field.apiKey.placeholder')
            }
            className="font-mono text-xs"
            aria-invalid={Boolean(err.apiKey)}
            aria-label={t('settings.providers.page.custom.field.apiKey.label')}
          />
          {err.apiKey ? <p className="mt-1 typography-meta text-[var(--status-error)]">{err.apiKey}</p> : null}
          {unsupportedReference && <p role="alert" className={SETTINGS_HELPER_CLASS}>{t('settings.providers.page.custom.remoteCredentials')}</p>}
        </SettingsStackedField>
      </SettingsSection>

      <SettingsSection
        title={t('settings.providers.page.custom.models.title')}
        contentClassName={SETTINGS_FIELDS_STACK_CLASS}
      >
        {supportsDiscovery && <ProviderDiscoveryMode
          discovery={discovery}
          disabled={busy}
          onChange={(value) => {
            const blank = !value && !form.models.length ? createModelRow() : null;
            if (blank) {
              setPlaceholderRow(blank.row);
              setExpandedRows(new Set([blank.row]));
            }
            setForm((previous) => ({
              ...previous,
              discovery: value ? { ...initialValues?.discovery, ...value } : null,
              models: blank ? [blank] : previous.models,
            }));
            setModelErrors([]);
          }}
        />}
        {!remote && <SettingsStackedField
          label={t('settings.providers.page.custom.field.canonical.label')}
          info={t('settings.providers.page.custom.field.canonical.info')}
          description={canonicalNote}
          descriptionPlacement="after"
        >
          <CanonicalProviderPicker
            value={form.canonical ?? ''}
            providers={canonicalOptions}
            loading={catalogProviders === 'loading'}
            disabled={busy}
            onSelect={(value) => setForm((prev) => ({
              ...prev,
              canonical: value || (prev.canonical === null ? null : ''),
            }))}
          />
        </SettingsStackedField>}

        {!discovery && <div className={`${SETTINGS_CONTROL_CLUSTER_CLASS} space-y-2`}>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void discoverModels()}
              disabled={busy || discovering || unsupportedReference || !form.baseURL.trim()}
              aria-busy={discovering}
            >
              <ButtonFeedback state={discovering ? 'pending' : null}>
                <Icon name="search" className="size-3.5" />
                {t('settings.providers.page.custom.discovery.fetch')}
              </ButtonFeedback>
            </Button>
            <SettingsInfoHint>{t('settings.providers.page.custom.discovery.info')}</SettingsInfoHint>
          </div>
          {savedKeyWithheld && !form.apiKey.trim() ? <p className={SETTINGS_HELPER_CLASS}>{t('settings.providers.page.custom.discovery.projectKey')}</p> : null}
          {discoveryError ? <p className="typography-meta text-[var(--status-error)]" role="alert">{discoveryError}</p> : null}
          {discoveredModels ? (
            <CustomProviderModelDiscovery
              models={discoveredModels}
              existingIds={new Set(form.models.map((model) => model.id.trim()).filter(Boolean))}
              onAdd={addDiscoveredModels}
              onCancel={() => setDiscoveredModels(null)}
            />
          ) : null}
        </div>}

        <div className={SETTINGS_CONTROL_CLUSTER_CLASS}>
          {!automaticPlaceholder && form.models.map((model, index) => (
            <CustomProviderModelRow
              key={model.row}
              model={model}
              errors={modelErrors[index]}
              expanded={expandedRows.has(model.row)}
              onToggle={() => toggleRow(model.row)}
              onChange={(key, value) => setModel(index, key, value)}
              onToggleCapability={(target, capability) => toggleCapability(index, target, capability)}
              onToolsChange={(tools) => setForm((previous) => ({
                ...previous,
                models: previous.models.map((entry, rowIndex) => rowIndex === index ? { ...entry, tools, capabilitiesKnown: { ...entry.capabilitiesKnown, tools: true }, metadataSource: 'manual' } : entry),
              }))}
              onImageGenerationChange={(imageGeneration) => setForm((previous) => ({
                ...previous,
                models: previous.models.map((entry, rowIndex) => rowIndex === index ? { ...entry, type: imageGeneration ? 'image' : 'chat' } : entry),
              }))}
              onRemove={discovery || form.models.length > 1 ? () => {
                setForm((prev) => ({
                  ...prev,
                  models: prev.models.filter((_, rowIndex) => rowIndex !== index),
                }));
                setModelErrors((prev) => prev.filter((_, rowIndex) => rowIndex !== index));
              } : undefined}
            />
          ))}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            const row = createModelRow();
            setForm((prev) => ({ ...prev, models: automaticPlaceholder ? [row] : [...prev.models, row] }));
            setModelErrors((prev) => [...prev, {}]);
            setExpandedRows((previous) => new Set([...previous, row.row]));
          }}
        >
          {t('settings.providers.page.custom.models.add')}
        </Button>
      </SettingsSection>

      <SettingsSection
        title={t('settings.providers.page.custom.headers.title')}
        contentClassName={SETTINGS_FIELDS_STACK_CLASS}
      >
        <p className={SETTINGS_HELPER_CLASS}>{t('settings.providers.page.custom.headers.description')}</p>
        {form.headers.map((header, index) => (
          <div key={header.row} className={`${SETTINGS_CONTROL_CLUSTER_CLASS} space-y-2`}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1 space-y-2">
                <div>
                  <label className={SETTINGS_FIELD_LABEL_CLASS}>
                    {t('settings.providers.page.custom.headers.keyLabel')}
                  </label>
                  <Input
                    value={header.key}
                    onChange={(event) => setHeader(index, 'key', event.target.value)}
                    placeholder={t('settings.providers.page.custom.headers.keyPlaceholder')}
                    className="mt-1 font-mono text-xs"
                    aria-label={t('settings.providers.page.custom.headers.keyLabel')}
                  />
                  {headerErrors[index]?.key ? (
                    <p className="mt-1 typography-meta text-[var(--status-error)]">{headerErrors[index]?.key}</p>
                  ) : null}
                </div>
                <div>
                  <label className={SETTINGS_FIELD_LABEL_CLASS}>
                    {t('settings.providers.page.custom.headers.valueLabel')}
                  </label>
                  <Input
                    value={header.value}
                    onChange={(event) => setHeader(index, 'value', event.target.value)}
                    placeholder={t('settings.providers.page.custom.headers.valuePlaceholder')}
                    className="mt-1 font-mono text-xs"
                    aria-label={t('settings.providers.page.custom.headers.valueLabel')}
                  />
                  {headerErrors[index]?.value ? (
                    <p className="mt-1 typography-meta text-[var(--status-error)]">{headerErrors[index]?.value}</p>
                  ) : null}
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className={SETTINGS_ICON_BUTTON_CLASS}
                disabled={form.headers.length <= 1}
                onClick={() => {
                  setForm((prev) => ({
                    ...prev,
                    headers: prev.headers.filter((_, rowIndex) => rowIndex !== index),
                  }));
                  setHeaderErrors((prev) => prev.filter((_, rowIndex) => rowIndex !== index));
                }}
                aria-label={t('settings.providers.page.custom.headers.remove')}
              >
                <Icon name="delete-bin" className="size-4" />
              </Button>
            </div>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setForm((prev) => ({ ...prev, headers: [...prev.headers, createHeaderRow()] }));
            setHeaderErrors((prev) => [...prev, {}]);
          }}
        >
          {t('settings.providers.page.custom.headers.add')}
        </Button>
      </SettingsSection>

      {!remote && <Collapsible open={certificateOpen} onOpenChange={setCertificateOpen}>
        <CollapsibleTrigger className="oc-control-focus focus-visible:ring-0 hover:bg-transparent [&_svg]:hover:text-foreground -mx-2 mt-8 w-auto justify-start gap-1.5">
          <span className={SETTINGS_SECTION_TITLE_CLASS}>{t('settings.providers.page.custom.tls.title')}</span>
          <Icon name="arrow-down-s" className={cn('size-4 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none', !certificateOpen && '-rotate-90 rtl:rotate-90')} />
        </CollapsibleTrigger>
        <CollapsibleContent className={`${SETTINGS_FIELDS_STACK_CLASS} pt-3`}>
          <p className={SETTINGS_HELPER_CLASS}>{t('settings.providers.page.custom.tls.description')}</p>
          <SettingsStackedField
            label={t('settings.providers.page.custom.tls.cert.label')}
            info={t('settings.providers.page.custom.tls.cert.info')}
          >
            <Input
              value={form.tls?.cert ?? ''}
              onChange={(event) => setTls('cert', event.target.value)}
              placeholder={t('settings.providers.page.custom.tls.cert.placeholder')}
              className="font-mono text-xs"
              aria-invalid={Boolean(err.tlsCert)}
              aria-label={t('settings.providers.page.custom.tls.cert.label')}
            />
            {err.tlsCert ? <p className="mt-1 typography-meta text-[var(--status-error)]">{err.tlsCert}</p> : null}
          </SettingsStackedField>
          <SettingsStackedField
            label={t('settings.providers.page.custom.tls.key.label')}
            info={t('settings.providers.page.custom.tls.key.info')}
          >
            <Input
              value={form.tls?.key ?? ''}
              onChange={(event) => setTls('key', event.target.value)}
              placeholder={t('settings.providers.page.custom.tls.key.placeholder')}
              className="font-mono text-xs"
              aria-invalid={Boolean(err.tlsKey)}
              aria-label={t('settings.providers.page.custom.tls.key.label')}
            />
            {err.tlsKey ? <p className="mt-1 typography-meta text-[var(--status-error)]">{err.tlsKey}</p> : null}
          </SettingsStackedField>
          <SettingsStackedField
            label={t('settings.providers.page.custom.tls.passphrase.label')}
            info={t('settings.providers.page.custom.tls.passphrase.info')}
          >
            <Input
              type="password"
              value={form.tls?.passphrase ?? ''}
              onChange={(event) => setTls('passphrase', event.target.value)}
              placeholder={t('settings.providers.page.custom.tls.passphrase.placeholder')}
              className="font-mono text-xs"
              aria-label={t('settings.providers.page.custom.tls.passphrase.label')}
            />
          </SettingsStackedField>
        </CollapsibleContent>
      </Collapsible>}

      <div className="flex flex-wrap items-center gap-2 py-4">
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
            {t('settings.providers.page.custom.actions.back')}
          </Button>
        ) : null}
        {onDisconnect ? (
          <BusyButton
            type="button"
            variant="destructive"
            onClick={() => void onDisconnect()}
            busy={busy}
          >
            {t('settings.providers.page.actions.disconnect')}
          </BusyButton>
        ) : null}
        <BusyButton type="submit" busy={busy} pending={busy} disabled={unsupportedReference}>
          {isEdit
              ? t('settings.providers.page.custom.actions.update')
              : t('settings.providers.page.custom.actions.save')}
        </BusyButton>
      </div>
    </form>
  );
};
