import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/components/ui';
import { useSettingsDirectory } from '@/hooks/useSettingsDirectory';
import { CUSTOM_PROVIDER_PROTOCOLS } from '@/components/sections/providers/custom-provider-form';
import { removeProviderCredentials, storeCustomProviderKey } from '@/components/sections/providers/provider-key-writes';
import { useI18n } from '@/lib/i18n';
import { loadIntegrationCatalog, peekIntegrationCatalog } from '@/lib/opencode/integration-catalog';
import { updateDesktopSettings } from '@/lib/persistence';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { reloadOpenCodeConfiguration } from '@/stores/useAgentsStore';
import { selectProvidersForDirectory } from '@/stores/config/selectors';
import { useConfigStore } from '@/stores/useConfigStore';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';
import { isChannelBuild, isCustomerModelProvider } from '@maduoduo/ui/build-profile';
import {
  customerModelKey,
  getCustomerProviderSourceLabel,
  groupCustomerModels,
  inferCustomerServiceID,
  listCustomerServiceChoices,
  SERVICE_PROVIDERS,
  type CustomerModelCategory,
  type CustomerModelModel,
  type CustomerModelProvider,
  type ServiceProvider,
} from './service-catalog';
import {
  buildCustomerModelDiscoveryBody,
  buildCustomerModelUpsertBody,
  customerModelFingerprint,
  DEFAULT_CUSTOMER_MODEL_CONTEXT,
  DEFAULT_CUSTOMER_MODEL_OUTPUT,
  emptyCustomerModelDraft,
  resolveCustomerProviderID,
  type CustomerModelDraft,
} from './customer-model-writes';

const CATEGORY_LABEL_KEYS = {
  channelDedicated: 'settings.customerModels.category.channelDedicated',
  custom: 'settings.customerModels.category.custom',
  vendors: 'settings.customerModels.category.vendors',
} as const satisfies Record<CustomerModelCategory, string>;

const SERVICE_PROVIDER_BY_ID = new Map(SERVICE_PROVIDERS.map((provider) => [provider.id, provider]));

const ServiceMark: React.FC<{ service: ServiceProvider }> = ({ service }) => (
  <span
    className={cn('grid size-6 shrink-0 place-items-center rounded-md', service.markClassName)}
    aria-hidden="true"
  >
    {service.logoSrc ? (
      <img src={service.logoSrc} alt="" className="size-4 object-contain" draggable={false} />
    ) : (
      <span className="typography-micro font-semibold">{service.mark}</span>
    )}
  </span>
);

const directoryQuery = (directory: string | null): string => (
  directory ? `?directory=${encodeURIComponent(directory)}` : ''
);

export const CustomerModelConfigPage: React.FC = () => {
  const { t } = useI18n();
  const settingsDirectory = useSettingsDirectory();
  const providers = useConfigStore((state) => selectProvidersForDirectory(state, settingsDirectory));
  const isConnected = useConfigStore((state) => state.isConnected);
  const isInitialized = useConfigStore((state) => state.isInitialized);
  const loadProviders = useConfigStore((state) => state.loadProviders);
  const settingsDefaultModel = useConfigStore((state) => state.settingsDefaultModel);
  const setSettingsDefaultModel = useConfigStore((state) => state.setSettingsDefaultModel);
  const setSettingsDefaultVariant = useConfigStore((state) => state.setSettingsDefaultVariant);
  const setCurrentVariant = useConfigStore((state) => state.setCurrentVariant);
  const setProvider = useConfigStore((state) => state.setProvider);
  const setModel = useConfigStore((state) => state.setModel);
  const hiddenModels = useUIStore((state) => state.hiddenModels);
  const toggleHiddenModel = useUIStore((state) => state.toggleHiddenModel);

  const [query, setQuery] = React.useState('');
  const [editorOpen, setEditorOpen] = React.useState(false);
  const [dialogStep, setDialogStep] = React.useState<'service' | 'form'>('service');
  const [draft, setDraft] = React.useState<CustomerModelDraft>(emptyCustomerModelDraft);
  const [showApiKey, setShowApiKey] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [testedFingerprint, setTestedFingerprint] = React.useState<string | null>(null);

  const customProviders = React.useMemo(
    () => providers.filter((provider) => isCustomerModelProvider(provider.id)),
    [providers],
  );
  const groups = React.useMemo(
    () => groupCustomerModels(customProviders, { query, isChannel: isChannelBuild }),
    [customProviders, query],
  );
  const serviceChoices = React.useMemo(
    () => listCustomerServiceChoices({ isChannel: isChannelBuild }),
    [],
  );

  React.useEffect(() => {
    if (!isConnected || !isInitialized) return;
    void loadProviders({ directory: settingsDirectory, source: 'customerModelConfig:mount' });
  }, [isConnected, isInitialized, loadProviders, settingsDirectory]);

  const openAddDialog = React.useCallback(() => {
    setDraft(emptyCustomerModelDraft());
    setDialogStep('service');
    setShowApiKey(false);
    setTestedFingerprint(null);
    setEditorOpen(true);
  }, []);

  const closeEditor = React.useCallback(() => {
    if (saving || testing) return;
    setEditorOpen(false);
    setShowApiKey(false);
  }, [saving, testing]);

  const chooseService = (service: ServiceProvider) => {
    setDraft({ ...emptyCustomerModelDraft(), serviceID: service.id, url: service.baseURL });
    setTestedFingerprint(null);
    setDialogStep('form');
  };

  const update = (field: keyof CustomerModelDraft, value: string) => {
    setTestedFingerprint(null);
    setDraft((current) => ({ ...current, [field]: value }));
  };

  const editModel = (provider: CustomerModelProvider, model: CustomerModelModel) => {
    setDraft({
      providerID: provider.id,
      serviceID: inferCustomerServiceID(provider),
      url: typeof provider.settings?.baseURL === 'string' ? provider.settings.baseURL : '',
      apiKey: '',
      modelName: model?.id ?? '',
      context: String(model?.limit?.context ?? DEFAULT_CUSTOMER_MODEL_CONTEXT),
      output: String(model?.limit?.output ?? DEFAULT_CUSTOMER_MODEL_OUTPUT),
      multimodal: Boolean(model?.capabilities?.input?.some((modality) => modality === 'image' || modality === 'pdf')),
    });
    setDialogStep('form');
    setShowApiKey(false);
    setTestedFingerprint(null);
    setEditorOpen(true);
  };

  const testConnectivity = async () => {
    const url = draft.url.trim();
    const modelName = draft.modelName.trim();
    if (!url || !modelName || (!draft.providerID && !draft.apiKey.trim())) {
      toast.error(t('settings.customerModels.invalidConfig'));
      return;
    }
    try {
      const parsedUrl = new URL(url);
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) throw new Error('invalid');
    } catch {
      toast.error(t('settings.customerModels.invalidURL'));
      return;
    }
    setTesting(true);
    try {
      const response = await runtimeFetch('/api/provider/discover-models', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(buildCustomerModelDiscoveryBody({
          providerID: draft.providerID,
          baseURL: url,
          apiKey: draft.apiKey.trim(),
        })),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || t('settings.customerModels.testFailed'));
      setTestedFingerprint(customerModelFingerprint(draft));
      toast.success(t('settings.customerModels.testPassed'));
    } catch (error) {
      toast.error(t('settings.customerModels.testFailed'), {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    const url = draft.url.trim();
    const modelName = draft.modelName.trim();
    const context = Number(draft.context);
    const output = Number(draft.output);
    try {
      const parsedUrl = new URL(url);
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) throw new Error('invalid');
    } catch {
      toast.error(t('settings.customerModels.invalidURL'));
      return;
    }
    if (!modelName || !Number.isSafeInteger(context) || context <= 0 || !Number.isSafeInteger(output) || output <= 0 || output > context) {
      toast.error(t('settings.customerModels.invalidConfig'));
      return;
    }
    if (!draft.providerID && !draft.apiKey.trim()) {
      toast.error(t('settings.providers.page.toast.apiKeyRequired'));
      return;
    }
    if (testedFingerprint !== customerModelFingerprint(draft)) {
      toast.error(t('settings.customerModels.testRequired'));
      return;
    }

    setSaving(true);
    try {
      const providerID = resolveCustomerProviderID(draft, modelName);
      const existing = providers.find((provider) => provider.id === providerID);
      const service = SERVICE_PROVIDER_BY_ID.get(draft.serviceID);
      const providerName = (typeof existing?.name === 'string' && existing.name.trim())
        ? existing.name
        : service && service.id !== 'custom'
          ? service.label
          : modelName;
      const body = buildCustomerModelUpsertBody({
        providerID,
        providerName,
        providerPackage: typeof existing?.package === 'string' && existing.package
          ? existing.package
          : CUSTOM_PROVIDER_PROTOCOLS['openai-chat'],
        baseURL: url,
        modelID: modelName,
        modelName,
        context,
        output,
        multimodal: draft.multimodal,
        hasCredential: Boolean(draft.apiKey.trim()) || Boolean(draft.providerID),
      });
      const response = await runtimeFetch(`/api/provider${directoryQuery(settingsDirectory)}`, {
        method: 'PUT',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || t('settings.customerModels.saveFailed'));
      if (draft.apiKey.trim()) {
        await storeCustomProviderKey(settingsDirectory, { integrationID: providerID, key: draft.apiKey.trim() });
      }
      await reloadOpenCodeConfiguration({ scopes: ['providers'] });
      await loadProviders({ directory: settingsDirectory, source: 'customerModelConfig:save', fresh: true });
      toast.success(t('settings.customerModels.saved'));
      setEditorOpen(false);
      setShowApiKey(false);
    } catch (error) {
      toast.error(t('settings.customerModels.saveFailed'), {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setSaving(false);
    }
  };

  const setAsDefault = async () => {
    const modelName = draft.modelName.trim();
    if (!draft.providerID || !modelName) return;
    const defaultModel = `${draft.providerID}/${modelName}`;
    setSaving(true);
    try {
      await updateDesktopSettings({ defaultModel, defaultVariant: '' });
      setSettingsDefaultModel(defaultModel);
      setSettingsDefaultVariant(undefined);
      setCurrentVariant(undefined);
      setProvider(draft.providerID);
      setModel(modelName);
      toast.success(t('settings.customerModels.defaultSet'));
    } catch (error) {
      toast.error(t('settings.customerModels.defaultFailed'), {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    const providerID = draft.providerID;
    if (!providerID) return;
    const defaultModelBeforeDelete = useConfigStore.getState().settingsDefaultModel;
    setSaving(true);
    try {
      const response = await runtimeFetch(`/api/provider/${encodeURIComponent(providerID)}/auth?scope=all${settingsDirectory ? `&directory=${encodeURIComponent(settingsDirectory)}` : ''}`, {
        method: 'DELETE',
        headers: { Accept: 'application/json' },
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || t('settings.customerModels.deleteFailed'));
      const catalog = peekIntegrationCatalog(settingsDirectory)
        ?? await loadIntegrationCatalog(settingsDirectory).catch(() => null);
      if (catalog) {
        await removeProviderCredentials(settingsDirectory, catalog.integrations, providerID).catch(() => undefined);
      }
      await reloadOpenCodeConfiguration({ scopes: ['providers'] });
      await loadProviders({ directory: settingsDirectory, source: 'customerModelConfig:delete', fresh: true });
      if (defaultModelBeforeDelete?.startsWith(`${providerID}/`)) {
        const state = useConfigStore.getState();
        const remainingProvider = state.providers
          .filter((provider) => isCustomerModelProvider(provider.id))
          .find((provider) => provider.models.length > 0);
        const replacement = remainingProvider?.models[0]
          ? `${remainingProvider.id}/${remainingProvider.models[0].id}`
          : '';
        await updateDesktopSettings({ defaultModel: replacement, defaultVariant: '' });
        setSettingsDefaultModel(replacement || undefined);
        setSettingsDefaultVariant(undefined);
      }
      toast.success(t('settings.customerModels.deleted'));
      setEditorOpen(false);
    } catch (error) {
      toast.error(t('settings.customerModels.deleteFailed'), {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setSaving(false);
    }
  };

  const draftService = SERVICE_PROVIDER_BY_ID.get(draft.serviceID);
  const saveDisabled = saving || testing || !testedFingerprint;
  const isEditing = Boolean(draft.providerID);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden" data-settings-item="providers.customer-models">
      <header className="shrink-0 border-b border-[var(--interactive-border)]">
        <div className="mx-auto w-full max-w-3xl px-3 pb-4 pt-3 sm:px-6 sm:pb-5 sm:pt-8">
          <h2 className="text-[16px] font-semibold text-foreground">{t('settings.customerModels.title')}</h2>
          <p className="mt-1 text-[13px] text-muted-foreground">{t('settings.customerModels.description')}</p>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-4xl px-4 py-5 sm:px-6">
          <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center">
            <label className="relative min-w-0 flex-1">
              <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('settings.customerModels.searchPlaceholder')}
                aria-label={t('settings.customerModels.searchPlaceholder')}
                className="h-9 rounded-md pl-9"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-1 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-[var(--interactive-hover)] hover:text-foreground"
                  aria-label={t('settings.customerModels.searchClear')}
                >
                  <Icon name="close" className="size-3.5" />
                </button>
              ) : null}
            </label>
            <Button size="sm" className="h-9 self-start sm:self-auto" onClick={openAddDialog}>
              <Icon name="add" className="size-4" />
              {t('settings.customerModels.addModel')}
            </Button>
          </div>

          {groups.length === 0 ? (
            <div className="flex min-h-56 flex-col items-center justify-center rounded-lg border border-dashed border-[var(--interactive-border)] px-6 text-center">
              <span className="grid size-10 place-items-center rounded-full bg-[var(--surface-muted)] text-muted-foreground">
                <Icon name={query ? 'search' : 'sparkling'} className="size-5" />
              </span>
              <p className="mt-3 text-[14px] font-medium text-foreground">
                {t(query ? 'settings.customerModels.emptyNoMatch' : 'settings.customerModels.emptyNoModels')}
              </p>
              <p className="mt-1 text-[13px] text-muted-foreground">
                {t(query ? 'settings.customerModels.emptyNoMatchHint' : 'settings.customerModels.emptyNoModelsHint')}
              </p>
              {!query ? (
                <Button size="sm" className="mt-4" onClick={openAddDialog}>
                  <Icon name="add" className="size-4" />
                  {t('settings.customerModels.addModel')}
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="space-y-6">
              {groups.map((group, index) => {
                const previousCategory = index > 0 ? groups[index - 1].category : null;
                return (
                <React.Fragment key={group.service.id}>
                  {group.category !== previousCategory ? (
                    <h3 className="pt-2 text-[15px] font-semibold text-foreground">
                      {t(CATEGORY_LABEL_KEYS[group.category])}
                    </h3>
                  ) : null}
                  <section aria-labelledby={`customer-model-provider-${group.service.id}`}>
                    <div className="mb-2 flex items-center gap-2 px-1">
                      <ServiceMark service={group.service} />
                      <h3 id={`customer-model-provider-${group.service.id}`} className="text-[14px] font-medium text-foreground">
                        {group.service.label}
                      </h3>
                      <span className="typography-micro text-muted-foreground">{group.entries.length}</span>
                    </div>
                    <div className="overflow-hidden rounded-lg border border-[var(--interactive-border)] bg-[var(--surface-elevated)] divide-y divide-[var(--interactive-border)]">
                      {group.entries.map(({ provider, model }) => {
                        const modelName = typeof model.name === 'string' && model.name.trim() ? model.name : model.id;
                        const sourceLabel = getCustomerProviderSourceLabel(provider);
                        const modelKey = customerModelKey(provider.id, model.id);
                        const isEnabled = !hiddenModels.some((item) => item.providerID === provider.id && item.modelID === model.id);
                        const isDefault = settingsDefaultModel === modelKey;
                        return (
                          <div key={modelKey} className="flex min-h-12 items-center gap-3 px-4 py-2">
                            <button
                              type="button"
                              onClick={() => editModel(provider, model)}
                              className="min-w-0 flex-1 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)]"
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <span className="min-w-0 flex-1" title={`${modelName} · ${sourceLabel}`}>
                                  <span className="block truncate text-[13px] font-medium text-foreground">{modelName}</span>
                                  <span className="block truncate text-[11px] text-muted-foreground">{sourceLabel}</span>
                                </span>
                                {isDefault ? (
                                  <span className="typography-micro shrink-0 rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-foreground">
                                    {t('settings.customerModels.default')}
                                  </span>
                                ) : null}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => editModel(provider, model)}
                              className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-[var(--interactive-hover)] hover:text-foreground"
                              aria-label={t('settings.customerModels.editModel')}
                              title={t('settings.customerModels.editModel')}
                            >
                              <Icon name="edit-2" className="size-4" />
                            </button>
                            <Switch
                              checked={isEnabled}
                              onCheckedChange={() => toggleHiddenModel(provider.id, model.id)}
                              aria-label={t(isEnabled ? 'settings.customerModels.disableModel' : 'settings.customerModels.enableModel', { model: modelName })}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </React.Fragment>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <Dialog open={editorOpen} onOpenChange={(open) => { if (!open) closeEditor(); }}>
        <DialogContent
          className="w-[min(35rem,calc(100vw-1.5rem))] max-w-[35rem] gap-0 p-0"
          showCloseButton={!saving && !testing}
        >
          {dialogStep === 'service' ? (
            <>
              <DialogHeader className="border-b border-[var(--interactive-border)] px-5 py-4 pe-11">
                <DialogTitle className="text-[16px]">{t('settings.customerModels.chooseService')}</DialogTitle>
                <DialogDescription>{t('settings.customerModels.chooseServiceHint')}</DialogDescription>
              </DialogHeader>
              <div className="grid max-h-[min(31rem,65vh)] grid-cols-1 gap-2 overflow-y-auto p-5 sm:grid-cols-2">
                {serviceChoices.map(({ category, services }) => (
                  <React.Fragment key={category}>
                    <h3 className="col-span-full pt-1 text-[14px] font-semibold text-foreground">
                      {t(CATEGORY_LABEL_KEYS[category])}
                    </h3>
                    {services.map((service) => (
                      <button
                        key={service.id}
                        type="button"
                        onClick={() => chooseService(service)}
                        className="flex min-h-14 items-center gap-3 rounded-md border border-[var(--interactive-border)] bg-[var(--surface-elevated)] px-3 py-2 text-start transition-colors hover:bg-[var(--interactive-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)]"
                      >
                        <ServiceMark service={service} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-foreground">{service.label}</span>
                          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                            {service.baseURL || t('settings.customerModels.manualBaseURL')}
                          </span>
                        </span>
                      </button>
                    ))}
                  </React.Fragment>
                ))}
              </div>
            </>
          ) : (
            <>
              <DialogHeader className="border-b border-[var(--interactive-border)] px-5 py-4 pe-11">
                <div className="flex items-center gap-1.5">
                  {!draft.providerID ? (
                    <button
                      type="button"
                      className="grid size-7 shrink-0 place-items-center rounded-md text-foreground transition-colors hover:bg-[var(--interactive-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)] disabled:pointer-events-none disabled:opacity-40"
                      disabled={saving || testing}
                      aria-label={t('settings.customerModels.chooseService')}
                      title={t('settings.customerModels.chooseService')}
                      onClick={() => setDialogStep('service')}
                    >
                      <Icon name="arrow-left" className="size-[18px]" />
                    </button>
                  ) : null}
                  <DialogTitle className="text-[16px]">
                    {t(isEditing ? 'settings.customerModels.editModel' : 'settings.customerModels.addModel')}
                  </DialogTitle>
                </div>
                <DialogDescription className="flex items-center gap-2">
                  {draftService ? <ServiceMark service={draftService} /> : null}
                  <span>{draftService?.label || t('settings.customerModels.category.custom')}</span>
                </DialogDescription>
              </DialogHeader>

              <div className="max-h-[min(34rem,65vh)] space-y-4 overflow-y-auto px-5 py-4">
                <label className="block">
                  <span className="text-[13px] font-medium text-foreground">
                    {t('settings.customerModels.apiAddress')}
                  </span>
                  {!draftService || draftService.id === 'custom' ? (
                    <Input
                      className="mt-1.5 h-9 font-mono"
                      placeholder={t('settings.providers.page.custom.field.baseURL.placeholder')}
                      value={draft.url}
                      onChange={(event) => update('url', event.target.value)}
                    />
                  ) : draftService.endpoints && draftService.endpoints.length > 0 ? (
                    <Select value={draft.url} onValueChange={(value) => update('url', value)}>
                      <SelectTrigger className="mt-1.5 h-9 w-full">
                        <SelectValue placeholder={t('settings.customerModels.selectEndpoint')} />
                      </SelectTrigger>
                      <SelectContent className="w-[var(--anchor-width)] max-w-[calc(100vw-2rem)]">
                        {draftService.endpoints.map((endpoint) => (
                          <SelectItem key={endpoint.url} value={endpoint.url} className="items-start py-2">
                            <span className="flex min-w-0 flex-col items-start gap-0.5 whitespace-normal">
                              <span className="font-medium text-foreground">{t(endpoint.labelKey)}</span>
                              <span className="break-all font-mono text-muted-foreground">{endpoint.url}</span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input className="mt-1.5 h-9 font-mono" value={draftService.baseURL} readOnly disabled />
                  )}
                </label>

                <label className="block">
                  <span className="text-[13px] font-medium text-foreground">
                    {t('settings.customerModels.apiKey')}
                  </span>
                  <div className="relative mt-1.5">
                    <Input
                      className="h-9 pe-10 font-mono"
                      type={showApiKey ? 'text' : 'password'}
                      placeholder={t(isEditing
                        ? 'settings.providers.page.custom.field.apiKey.editPlaceholder'
                        : 'settings.providers.page.custom.field.apiKey.placeholder')}
                      value={draft.apiKey}
                      onChange={(event) => update('apiKey', event.target.value)}
                    />
                    <button
                      type="button"
                      className="absolute end-1 top-1 grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-[var(--interactive-hover)] hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                      disabled={!draft.apiKey}
                      aria-label={t('settings.providers.page.actions.showAll')}
                      onClick={() => setShowApiKey((current) => !current)}
                    >
                      <Icon name={showApiKey ? 'eye-off' : 'eye'} className="size-4" />
                    </button>
                  </div>
                </label>

                <label className="block">
                  <span className="text-[13px] font-medium text-foreground">
                    {t('settings.providers.page.custom.models.nameLabel')}
                  </span>
                  <Input
                    className="mt-1.5 h-9"
                    placeholder={t('settings.providers.page.custom.models.namePlaceholder')}
                    value={draft.modelName}
                    onChange={(event) => update('modelName', event.target.value)}
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-[13px] font-medium text-foreground">
                      {t('settings.customerModels.contextLength')}
                    </span>
                    <Input className="mt-1.5 h-9 font-mono" type="number" min="1" value={draft.context} onChange={(event) => update('context', event.target.value)} />
                  </label>
                  <label className="block">
                    <span className="text-[13px] font-medium text-foreground">
                      {t('settings.customerModels.outputLength')}
                    </span>
                    <Input className="mt-1.5 h-9 font-mono" type="number" min="1" value={draft.output} onChange={(event) => update('output', event.target.value)} />
                  </label>
                </div>

                <div className="flex items-center justify-between gap-4 py-1">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-foreground">{t('settings.customerModels.multimodal')}</div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">{t('settings.customerModels.multimodalHint')}</div>
                  </div>
                  <Switch
                    checked={draft.multimodal}
                    onCheckedChange={(checked) => {
                      setTestedFingerprint(null);
                      setDraft((current) => ({ ...current, multimodal: checked }));
                    }}
                    aria-label={t('settings.customerModels.multimodal')}
                  />
                </div>
              </div>

              <DialogFooter className="items-center border-t border-[var(--interactive-border)] px-5 py-4 sm:justify-between">
                <div className="flex items-center gap-1.5">
                  {isEditing ? (
                    <Button size="sm" variant="destructive" disabled={saving || testing} onClick={() => void remove()}>
                      <Icon name="delete-bin" className="size-4" />
                      {t('settings.customerModels.deleteModel')}
                    </Button>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  {isEditing && draft.providerID ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={saving || testing || settingsDefaultModel === `${draft.providerID}/${draft.modelName.trim()}`}
                      onClick={() => void setAsDefault()}
                    >
                      {settingsDefaultModel === `${draft.providerID}/${draft.modelName.trim()}`
                        ? t('settings.customerModels.currentDefault')
                        : t('settings.customerModels.setAsDefault')}
                    </Button>
                  ) : null}
                  <Button size="sm" variant="outline" disabled={saving || testing} onClick={() => void testConnectivity()}>
                    {testing ? <Icon name="loader-4" className="size-4 animate-spin" /> : null}
                    {testing ? t('settings.customerModels.testing') : t('settings.customerModels.testConnection')}
                  </Button>
                  <Button size="sm" disabled={saveDisabled} onClick={() => void save()}>
                    {saving ? <Icon name="loader-4" className="size-4 animate-spin" /> : null}
                    {t(isEditing ? 'settings.customerModels.saveChanges' : 'settings.customerModels.addModel')}
                  </Button>
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
