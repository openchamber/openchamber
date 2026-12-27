import React from 'react';
import { ModelSelector } from '@/components/sections/agents/ModelSelector';
import { AgentSelector } from '@/components/sections/commands/AgentSelector';
import {
  SettingsSection,
  SettingsFieldRow,
  SettingsCheckboxRow,
  SETTINGS_HELPER_CLASS,
} from '@/components/sections/shared/SettingsSection';
import { CompactionSettings } from './CompactionSettings';
import { SessionTitleModelField } from './SessionTitleModelField';
import { SessionWarmingCheckbox } from './SessionWarmingCheckbox';
import { SettingsInlineLink } from '@/components/sections/classification/JevAccessNote';
import { SessionWarmingModeField } from './SessionWarmingModeField';
import { PermissionDefaultModeField } from './PermissionDefaultModeField';
import { isVSCodeRuntime } from '@/lib/desktop';
import { loadDesktopSettings, updateDesktopSettings } from '@/lib/persistence';
import { selectConfigAgentsForDirectory, selectIsModelMissingFromCatalog, useConfigStore } from '@/stores/useConfigStore';
import { useChatsRoot } from '@/hooks/useChatsRoot';
import { useUIStore } from '@/stores/useUIStore';
import { useSelectionStore } from '@/sync/selection-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useI18n } from '@/lib/i18n';
import { parseModelIdentifier } from '@/lib/modelIdentifier';
import { isAutoModel } from '@/lib/routing/autoModel';
import { useCallableModelProviders } from '@/hooks/useCallableModelProviders';
import { isPrimaryMode } from '@/components/chat/mobileControlsUtils';

const getDisplayModel = (
  storedModel: string | undefined
): { providerId: string; modelId: string } => {
  const parsed = parseModelIdentifier(storedModel);
  if (parsed) {
    return parsed;
  }

  return { providerId: '', modelId: '' };
};

export const DefaultsSettings: React.FC = () => {
  const { t } = useI18n();
  const setProvider = useConfigStore((state) => state.setProvider);
  const setModel = useConfigStore((state) => state.setModel);
  const setAgent = useConfigStore((state) => state.setAgent);
  const setCurrentVariant = useConfigStore((state) => state.setCurrentVariant);
  const setCurrentVariantOverride = useConfigStore((state) => state.setCurrentVariantOverride);
  const setSettingsDefaultModel = useConfigStore((state) => state.setSettingsDefaultModel);
  const setSettingsDefaultVariant = useConfigStore((state) => state.setSettingsDefaultVariant);
  const setSettingsDefaultAgent = useConfigStore((state) => state.setSettingsDefaultAgent);
  const setChatsDefaultModel = useConfigStore((state) => state.setChatsDefaultModel);
  const setChatsDefaultVariant = useConfigStore((state) => state.setChatsDefaultVariant);
  const setChatsDefaultAgent = useConfigStore((state) => state.setChatsDefaultAgent);
  const chatDraftOpen = useSessionUIStore((state) => (
    !state.currentSessionId && Boolean(state.newSessionDraft?.open) && state.newSessionDraft?.target === 'chat'
  ));
  const chatsRoot = useChatsRoot();
  const chatDraftKeepsModel = useConfigStore((state) => {
    const chatsModel = chatDraftOpen ? parseModelIdentifier(state.chatsDefaultModel) : null;
    return chatsModel !== null
      && !selectIsModelMissingFromCatalog(state, chatsRoot, chatsModel.providerId, chatsModel.modelId);
  });
  const chatDraftKeepsAgent = useConfigStore((state) => {
    if (!chatDraftOpen || !state.chatsDefaultAgent) return false;
    const agents = selectConfigAgentsForDirectory(state, chatsRoot);
    return agents.length === 0 || agents.some((agent) => agent.name === state.chatsDefaultAgent);
  });
  const selectionIsManual = useConfigStore((state) => state.selectionSource === 'manual');
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const getSessionModelSelection = useSelectionStore((state) => state.getSessionModelSelection);
  const getSessionAgentSelection = useSelectionStore((state) => state.getSessionAgentSelection);
  const agentIsPicked = useConfigStore((state) => state.agentSelectionSource === 'manual');
  const pickedAgentPinsModel = useConfigStore((state) => {
    if (state.agentSelectionSource !== 'manual') return false;
    const agent = state.agents.find((candidate) => candidate.name === state.currentAgentName);
    return Boolean(agent?.model?.providerID && agent.model.id);
  });
  const chatHasOwnModel = Boolean(
    pickedAgentPinsModel
    || (selectionIsManual && currentSessionId && getSessionModelSelection(currentSessionId)),
  );
  const chatHasOwnAgent = Boolean(
    agentIsPicked && currentSessionId && getSessionAgentSelection(currentSessionId),
  );
  const isVSCode = React.useMemo(() => isVSCodeRuntime(), []);
  const requestSettingsJump = useUIStore((state) => state.requestSettingsJump);
  const providers = useConfigStore((state) => state.providers);
  const modelsMetadata = useConfigStore((state) => state.modelsMetadata);

  const [defaultModel, setDefaultModel] = React.useState<string | undefined>();
  const [defaultVariant, setDefaultVariant] = React.useState<string | undefined>();
  const [defaultAgent, setDefaultAgent] = React.useState<string | undefined>();
  const [smallModelUseDefault, setSmallModelUseDefault] = React.useState(true);
  const [smallModelOverride, setSmallModelOverride] = React.useState<string | undefined>();
  const [smallModelVariant, setSmallModelVariant] = React.useState<string | undefined>();
  const smallModelProviders = useCallableModelProviders() ?? [];
  const [walkthroughModelOverride, setWalkthroughModelOverride] = React.useState<string | undefined>();
  const [walkthroughModelVariant, setWalkthroughModelVariant] = React.useState<string | undefined>();
  const [fallbackModel, setFallbackModel] = React.useState<string | undefined>();
  const [fallbackVariant, setFallbackVariant] = React.useState<string | undefined>();
  const [chatsModel, setChatsModel] = React.useState<string | undefined>();
  const [chatsVariant, setChatsVariant] = React.useState<string | undefined>();
  const [chatsAgent, setChatsAgent] = React.useState<string | undefined>();
  const [isLoading, setIsLoading] = React.useState(true);

  const parsedModel = React.useMemo(() => getDisplayModel(defaultModel), [defaultModel]);
  const defaultModelMissing = useConfigStore((state) => (
    selectIsModelMissingFromCatalog(state, undefined, parsedModel.providerId, parsedModel.modelId)
  ));
  const parsedChatsModel = React.useMemo(() => getDisplayModel(chatsModel), [chatsModel]);
  const chatsModelNote = useConfigStore((state) => {
    if (!chatsRoot || !selectIsModelMissingFromCatalog(state, chatsRoot, parsedChatsModel.providerId, parsedChatsModel.modelId)) return null;
    const global = parseModelIdentifier(state.settingsDefaultModel);
    return global && !selectIsModelMissingFromCatalog(state, chatsRoot, global.providerId, global.modelId)
      ? 'settings.openchamber.defaults.field.chatsModelUnavailableUsesGlobal' as const
      : 'settings.openchamber.defaults.field.chatsModelUnavailable' as const;
  });

  React.useEffect(() => {
    const loadSettings = async () => {
      try {
        const data = await loadDesktopSettings();
        if (data) {
          setDefaultModel(data.defaultModel?.trim() || undefined);
          setDefaultVariant(data.defaultVariant?.trim() || undefined);
          setDefaultAgent(data.defaultAgent?.trim() || undefined);
          setChatsModel(data.chatsDefaultModel?.trim() || undefined);
          setChatsVariant(data.chatsDefaultVariant?.trim() || undefined);
          setChatsAgent(data.chatsDefaultAgent?.trim() || undefined);
          if (data.smallModelUseDefault !== undefined) setSmallModelUseDefault(data.smallModelUseDefault);
          setSmallModelOverride(data.smallModelOverride?.trim() || undefined);
          setSmallModelVariant(data.smallModelVariant?.trim() || undefined);
          setWalkthroughModelOverride(data.walkthroughModelOverride?.trim() || undefined);
          setWalkthroughModelVariant(data.walkthroughModelVariant?.trim() || undefined);
          setFallbackModel(data.fallbackModel?.trim() || undefined);
          setFallbackVariant(data.fallbackVariant?.trim() || undefined);
        }
      } catch (error) {
        console.warn('Failed to load defaults settings:', error);
      } finally {
        setIsLoading(false);
      }
    };
    loadSettings();
  }, []);

  const handleModelChange = React.useCallback(
    async (providerId: string, modelId: string) => {
      const newValue = providerId && modelId ? `${providerId}/${modelId}` : undefined;
      setDefaultModel(newValue);
      setDefaultVariant(undefined);
      setSettingsDefaultVariant(undefined);
      setSettingsDefaultModel(newValue);

      if (!chatHasOwnModel && !chatDraftKeepsModel) {
        setCurrentVariant(undefined);

        if (providerId && modelId) {
          const provider = providers.find((p) => p.id === providerId);
          if (provider || isAutoModel(providerId, modelId)) {
            setProvider(providerId);
            setModel(modelId);
          }
        }
      }

      void updateDesktopSettings({ defaultModel: newValue ?? '', defaultVariant: '' });
    },
    [chatDraftKeepsModel, chatHasOwnModel, providers, setCurrentVariant, setModel, setProvider, setSettingsDefaultModel, setSettingsDefaultVariant]
  );

  const handleVariantChange = React.useCallback(
    (newValue: string | undefined) => {
      setDefaultVariant(newValue);
      setSettingsDefaultVariant(newValue);
      if (!chatHasOwnModel && !chatDraftKeepsModel) {
        setCurrentVariantOverride(newValue ?? null, newValue);
      }

      void updateDesktopSettings({ defaultVariant: newValue ?? '' });
    },
    [chatDraftKeepsModel, chatHasOwnModel, setCurrentVariantOverride, setSettingsDefaultVariant]
  );

  const handleAgentChange = React.useCallback(
    (agentName: string) => {
      const newValue = agentName || undefined;
      setDefaultAgent(newValue);
      setSettingsDefaultAgent(newValue);

      if (agentName && !chatHasOwnAgent && !chatDraftKeepsAgent) {
        setAgent(agentName, chatDraftKeepsModel ? { keepModel: true } : undefined);
      }

      void updateDesktopSettings({ defaultAgent: newValue ?? '' });
    },
    [chatDraftKeepsAgent, chatDraftKeepsModel, chatHasOwnAgent, setAgent, setSettingsDefaultAgent]
  );

  const handleChatsModelChange = React.useCallback(
    (providerId: string, modelId: string) => {
      const newValue = providerId && modelId ? `${providerId}/${modelId}` : undefined;
      setChatsModel(newValue);
      setChatsVariant(undefined);
      setChatsDefaultVariant(undefined);
      setChatsDefaultModel(newValue);
      void updateDesktopSettings({ chatsDefaultModel: newValue ?? '', chatsDefaultVariant: '' });
    },
    [setChatsDefaultModel, setChatsDefaultVariant]
  );

  const handleChatsVariantChange = React.useCallback(
    (newValue: string | undefined) => {
      setChatsVariant(newValue);
      setChatsDefaultVariant(newValue);
      void updateDesktopSettings({ chatsDefaultVariant: newValue ?? '' });
    },
    [setChatsDefaultVariant]
  );

  const handleChatsAgentChange = React.useCallback(
    (agentName: string) => {
      const newValue = agentName || undefined;
      setChatsAgent(newValue);
      setChatsDefaultAgent(newValue);
      void updateDesktopSettings({ chatsDefaultAgent: newValue ?? '' });
    },
    [setChatsDefaultAgent]
  );

  const handleSmallModelUseDefaultChange = React.useCallback(
    (useDefault: boolean) => {
      setSmallModelUseDefault(useDefault);
      void updateDesktopSettings({ smallModelUseDefault: useDefault });
    },
    []
  );

  const handleSmallModelOverrideChange = React.useCallback(
    (providerId: string, modelId: string) => {
      const newValue = providerId && modelId ? `${providerId}/${modelId}` : undefined;
      setSmallModelOverride(newValue);
      setSmallModelVariant(undefined);
      void updateDesktopSettings({
          smallModelOverride: newValue ?? '',
          smallModelVariant: '',
        });
    },
    []
  );

  const handleSmallModelVariantChange = React.useCallback(
    (variant: string | undefined) => {
      setSmallModelVariant(variant);
      void updateDesktopSettings({ smallModelVariant: variant ?? '' });
    },
    []
  );

  const handleWalkthroughModelOverrideChange = React.useCallback(
    (providerId: string, modelId: string) => {
      const newValue = providerId && modelId ? `${providerId}/${modelId}` : undefined;
      setWalkthroughModelOverride(newValue);
      setWalkthroughModelVariant(undefined);
      void updateDesktopSettings({ walkthroughModelOverride: newValue ?? '', walkthroughModelVariant: '' });
    },
    []
  );

  const handleWalkthroughModelVariantChange = React.useCallback(
    (variant: string | undefined) => {
      setWalkthroughModelVariant(variant);
      void updateDesktopSettings({ walkthroughModelVariant: variant ?? '' });
    },
    []
  );

  const handleFallbackModelChange = React.useCallback(
    (providerId: string, modelId: string) => {
      const newValue = providerId && modelId ? `${providerId}/${modelId}` : undefined;
      setFallbackModel(newValue);
      setFallbackVariant(undefined);
      void updateDesktopSettings({ fallbackModel: newValue ?? '', fallbackVariant: '' });
    },
    []
  );

  const handleFallbackVariantChange = React.useCallback(
    (variant: string | undefined) => {
      setFallbackVariant(variant);
      void updateDesktopSettings({ fallbackVariant: variant ?? '' });
    },
    []
  );

  const isStructuredOutputCapable = React.useCallback(
    (providerId: string, modelId: string) =>
      modelsMetadata.get(`${providerId}/${modelId}`)?.structured_output !== false,
    [modelsMetadata]
  );

  const parsedSmallModel = React.useMemo(() => getDisplayModel(smallModelOverride), [smallModelOverride]);
  const parsedWalkthroughModel = React.useMemo(
    () => getDisplayModel(walkthroughModelOverride),
    [walkthroughModelOverride]
  );
  const parsedFallbackModel = React.useMemo(() => getDisplayModel(fallbackModel), [fallbackModel]);

  if (isLoading) {
    return null;
  }

  return (
    <>
      <SettingsSection
        title={t('settings.openchamber.defaults.newSessionsTitle')}
      >
        <div>
          <SettingsFieldRow
            settingsItem="sessions.default-model"
            label={t('settings.openchamber.defaults.field.model')}
            description={defaultModelMissing
              ? <span className="text-[var(--status-warning)]">{t('settings.openchamber.defaults.field.modelUnavailable')}</span>
              : undefined}
          >
            <ModelSelector
              providerId={parsedModel.providerId}
              modelId={parsedModel.modelId}
              onChange={handleModelChange}
              variant={defaultVariant}
              onVariantChange={handleVariantChange}
              offerAuto
            />
          </SettingsFieldRow>

          <SettingsFieldRow
            settingsItem="sessions.default-agent"
            label={t('settings.openchamber.defaults.field.agent')}
          >
            <AgentSelector
              agentName={defaultAgent || ''}
              onChange={handleAgentChange}
              filter={(agent) => isPrimaryMode(agent.mode)}
            />
          </SettingsFieldRow>

          {isVSCode ? null : <PermissionDefaultModeField agentName={defaultAgent} />}
        </div>
      </SettingsSection>

      {isVSCode || !chatsRoot ? null : (
        <SettingsSection
          title={t('settings.openchamber.defaults.chatsTitle')}
          info={t('settings.openchamber.defaults.chatsInfo')}
        >
          <div>
            <SettingsFieldRow
              settingsItem="sessions.chats-default-model"
              label={t('settings.openchamber.defaults.field.model')}
              description={chatsModelNote
                ? <span className="text-[var(--status-warning)]">{t(chatsModelNote)}</span>
                : undefined}
            >
              <ModelSelector
                directory={chatsRoot}
                providerId={parsedChatsModel.providerId}
                modelId={parsedChatsModel.modelId}
                onChange={handleChatsModelChange}
                variant={chatsVariant}
                onVariantChange={handleChatsVariantChange}
                offerAuto
              />
            </SettingsFieldRow>

            <SettingsFieldRow
              settingsItem="sessions.chats-default-agent"
              label={t('settings.openchamber.defaults.field.agent')}
            >
              <AgentSelector
                directory={chatsRoot}
                agentName={chatsAgent || ''}
                onChange={handleChatsAgentChange}
                filter={(agent) => isPrimaryMode(agent.mode)}
              />
            </SettingsFieldRow>
          </div>
        </SettingsSection>
      )}

      <SettingsSection title={t('settings.layout.sessions.helperModels.title')} settingsItem="sessions.small-model" contentClassName="space-y-2">
        <SettingsCheckboxRow
          settingsItem="sessions.small-model-use-default"
          checked={smallModelUseDefault}
          onChange={handleSmallModelUseDefaultChange}
          label={t('settings.openchamber.defaults.smallModel.useDefault')}
          ariaLabel={t('settings.openchamber.defaults.smallModel.useDefaultAria')}
          info={t('settings.openchamber.defaults.smallModel.description')}
        />
        <div>
          {!smallModelUseDefault ? (
            <>
              <SettingsFieldRow label={t('settings.openchamber.defaults.smallModel.title')}>
                <ModelSelector
                  providerId={parsedSmallModel.providerId}
                  modelId={parsedSmallModel.modelId}
                  onChange={handleSmallModelOverrideChange}
                  variant={smallModelVariant}
                  onVariantChange={handleSmallModelVariantChange}
                  allowedProviderIds={smallModelProviders}
                  placeholder={t('settings.openchamber.defaults.smallModel.default')}
                />
              </SettingsFieldRow>
            </>
          ) : null}
          {isVSCode ? null : <SessionTitleModelField allowedProviderIds={smallModelProviders} />}
          <SettingsFieldRow
            settingsItem="sessions.walkthrough-model"
            label={t('settings.openchamber.defaults.walkthroughModel.title')}
            info={t('settings.openchamber.defaults.walkthroughModel.description')}
          >
            <ModelSelector
              providerId={parsedWalkthroughModel.providerId}
              modelId={parsedWalkthroughModel.modelId}
              onChange={handleWalkthroughModelOverrideChange}
              variant={walkthroughModelVariant}
              onVariantChange={handleWalkthroughModelVariantChange}
              allowedProviderIds={smallModelProviders}
              isModelAllowed={isStructuredOutputCapable}
              placeholder={t('settings.openchamber.defaults.walkthroughModel.usesSmallModel')}
            />
          </SettingsFieldRow>
        </div>
      </SettingsSection>

      {isVSCode ? null : (
        <SettingsSection title={t('settings.openchamber.defaults.usageLimitsTitle')} contentClassName="space-y-1">
          <SettingsFieldRow
            settingsItem="sessions.fallback-model"
            label={t('settings.openchamber.defaults.field.fallbackModel')}
            info={t('settings.openchamber.defaults.field.fallbackModelInfo')}
          >
            <ModelSelector
              providerId={parsedFallbackModel.providerId}
              modelId={parsedFallbackModel.modelId}
              onChange={handleFallbackModelChange}
              variant={fallbackVariant}
              onVariantChange={handleFallbackVariantChange}
              allowedProviderIds={smallModelProviders}
              placeholder={t('settings.openchamber.defaults.field.fallbackModelNone')}
            />
          </SettingsFieldRow>
          <p className={SETTINGS_HELPER_CLASS}>
            {t('settings.openchamber.defaults.usageLimits.accountSwitching')}
            {' '}
            <SettingsInlineLink onClick={() => requestSettingsJump('providers')}>
              {t('settings.openchamber.defaults.usageLimits.openProviders')}
            </SettingsInlineLink>
          </p>
        </SettingsSection>
      )}
    </>
  );
};

export const SessionContextSettings: React.FC = () => {
  const { t } = useI18n();
  const isVSCode = isVSCodeRuntime();
  return (
    <>
      <CompactionSettings />
      <SettingsSection title={t('settings.openchamber.defaults.promptCacheTitle')}>
        {isVSCode ? <SessionWarmingCheckbox /> : <SessionWarmingModeField />}
      </SettingsSection>
    </>
  );
};
