import React from 'react';
import { Input } from '@/components/ui/input';
import { BusyButton } from '@/components/sections/BusyButton';
import { SettingsSection } from '@/components/sections/shared/SettingsSection';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { Icon } from "@/components/icon/Icon";
import type { IconName } from "@/components/icon/icons";
import { cn } from '@/lib/utils';
import { useDeviceInfo } from '@/lib/device';
import { useConfigStore } from '@/stores/useConfigStore';
import type { ModelMetadata } from '@/types';
import { formatCompactNumber } from '@/lib/numberFormat';
import { rankByQuery } from '@/lib/search/fuzzySearch';
import { useI18n } from '@/lib/i18n';
import type { useProviderModelVisibility } from '@/hooks/useProviderModelVisibility';
import type { Model } from '@/lib/opencode/model';

type ProviderModelVisibility = ReturnType<typeof useProviderModelVisibility>;

const formatTokens = (value?: number | null) => {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return null;
  }
  if (value === 0) {
    return '0';
  }
  const formatted = formatCompactNumber(value);
  return formatted.endsWith('.0') ? formatted.slice(0, -2) : formatted;
};

export const ProviderModelsSection: React.FC<{
  providerId: string;
  models: readonly Model[];
  canHideModels: boolean;
  visibility: ProviderModelVisibility;
}> = ({ providerId, models, canHideModels, visibility }) => {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const getModelMetadata = useConfigStore((state) => state.getModelMetadata);
  const [modelQuery, setModelQuery] = React.useState('');
  const providerModels = Array.isArray(models) ? models : [];
  const modelCountAccessory = (
    <span className="typography-micro text-muted-foreground font-normal">({providerModels.length})</span>
  );
  const filteredModels = rankByQuery(providerModels, modelQuery, (model) => [
    typeof model?.name === 'string' ? model.name : '',
    typeof model?.id === 'string' ? model.id : '',
  ]);

  return (
      <SettingsSection
        title={t('settings.providers.page.models.title')}
        titleAccessory={modelCountAccessory}
        headerAction={canHideModels ? (
          <div className="flex items-center gap-1">
            <BusyButton
              variant="outline"
              size="sm"
              onClick={() => {
                const allIds = providerModels
                  .map((model) => (typeof model?.id === 'string' ? model.id : ''))
                  .filter((id) => id.length > 0);
                void visibility.set(providerId, allIds, 'replace');
              }}
              busy={visibility.saving}
            >
              {t('settings.providers.page.actions.hideAll')}
            </BusyButton>
            <BusyButton
              variant="outline"
              size="sm"
              onClick={() => void visibility.set(providerId, [], 'replace')}
              busy={visibility.saving}
            >
              {t('settings.providers.page.actions.showAll')}
            </BusyButton>
          </div>
        ) : undefined}
        settingsItem="providers.models"
      >
            {visibility.saveFailed ? <p role="alert" className="typography-meta text-muted-foreground">{t('settings.common.status.saveFailed')}</p> : null}
            <div className="relative mb-2">
              <Icon name="search" className="absolute inset-s-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={modelQuery}
                onChange={(event) => setModelQuery(event.target.value)}
                placeholder={t('settings.providers.page.models.filterPlaceholder')}
                className="ps-8 w-full"
                inputSize="compact"
              />
            </div>

            {filteredModels.length === 0 ? (
              <p className="typography-meta text-muted-foreground py-4 text-center">{t('settings.providers.page.models.noModelsMatchFilter')}</p>
            ) : (
              <div className="divide-y divide-[var(--surface-subtle)]">
                {filteredModels.map((model) => {
                  const modelId = typeof model?.id === 'string' ? model.id : '';
                  const modelName = typeof model?.name === 'string' ? model.name : modelId;
                  const metadata = modelId ? getModelMetadata(providerId, modelId) as ModelMetadata | undefined : undefined;
                  const isHidden = canHideModels && visibility.hiddenModels.some(
                    (item) => item.providerID === providerId && item.modelID === modelId
                  );

                  const contextTokens = formatTokens(metadata?.limit?.context);
                  const outputTokens = formatTokens(metadata?.limit?.output);
                  const tokenSummary = [
                    contextTokens ? `${contextTokens} ${t('settings.providers.page.models.tokenBadge.context')}` : null,
                    outputTokens ? `${outputTokens} ${t('settings.providers.page.models.tokenBadge.output')}` : null,
                  ].filter(Boolean).join(' · ');

                  const capabilityIcons: Array<{ key: string; icon: IconName; label: string }> = [];
                  if (metadata?.tool_call) capabilityIcons.push({ key: 'tools', icon: "tools", label: t('settings.providers.page.models.capability.toolCalling') });
                  if (metadata?.reasoning) capabilityIcons.push({ key: 'reasoning', icon: "brain-ai-3", label: t('settings.providers.page.models.capability.reasoning') });
                  if (metadata?.attachment) capabilityIcons.push({ key: 'image', icon: "file-image", label: t('settings.providers.page.models.capability.imageInput') });

                  return (
                    <div key={modelId} className="py-1.5">
                      <div
                        className={cn(
                          "flex items-center gap-3",
                          isHidden && 'opacity-50',
                        )}
                      >
                      <span className="typography-meta font-medium text-foreground truncate flex-1 min-w-0">
                        {modelName}
                      </span>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {isMobile ? (
                          (tokenSummary || capabilityIcons.length > 0) ? (
                            <SettingsInfoHint className="h-6 w-6">
                              <div className="space-y-1.5">
                                {tokenSummary ? <div className="font-medium">{tokenSummary}</div> : null}
                                {capabilityIcons.map(({ key, icon: iconName, label }) => (
                                  <div key={key} className="flex items-center gap-1.5">
                                    <Icon name={iconName} className="h-3.5 w-3.5" />
                                    {label}
                                  </div>
                                ))}
                              </div>
                            </SettingsInfoHint>
                          ) : null
                        ) : (
                          <>
                        {tokenSummary ? (
                          <span className="typography-micro text-muted-foreground flex-shrink-0 oc-tile-inset px-1.5 py-0.5 rounded">
                            {tokenSummary}
                          </span>
                        ) : null}
                        {capabilityIcons.length > 0 && (
                          <div className="flex items-center gap-1 flex-shrink-0">
                            {capabilityIcons.map(({ key, icon: iconName, label }) => (
                              <span
                                key={key}
                                className="flex h-5 w-5 rounded items-center justify-center text-muted-foreground oc-tile-inset"
                                title={label}
                                aria-label={label}
                              >
                                <Icon name={iconName} className="h-3 w-3" />
                              </span>
                            ))}
                          </div>
                        )}
                          </>
                        )}
                        {canHideModels ? (
                        <button
                          type="button"
                          onClick={() => void visibility.set(providerId, [modelId], isHidden ? 'show' : 'hide')}
                          disabled={visibility.saving}
                          className="oc-control-focus flex h-6 w-6 items-center justify-center rounded text-muted-foreground outline-none hover:text-foreground"
                          title={isHidden ? t('settings.providers.page.models.actions.showModelInSelectors') : t('settings.providers.page.models.actions.hideModelFromSelectors')}
                          aria-label={isHidden ? t('settings.providers.page.models.actions.showModel') : t('settings.providers.page.models.actions.hideModel')}
                        >
                          {isHidden ? <Icon name="eye-off" className="h-3.5 w-3.5" /> : <Icon name="eye" className="h-3.5 w-3.5" />}
                        </button>
                        ) : null}
                      </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
      </SettingsSection>
  );
};
