import React from 'react';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { SettingsSection } from '@/components/sections/shared/SettingsSection';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import type { Model } from '@/lib/opencode/model';
import { formatCompactNumber } from '@/lib/numberFormat';
import { rankByQuery } from '@/lib/search/fuzzySearch';
import { useConfigStore } from '@/stores/useConfigStore';
import { useUIStore } from '@/stores/useUIStore';
import { cn } from '@/lib/utils';

const formatTokens = (value?: number | null) => {
  if (value == null || Number.isNaN(value)) {
    return null;
  }
  if (value === 0) {
    return '0';
  }
  const formatted = formatCompactNumber(value);
  return formatted.endsWith('.0') ? formatted.slice(0, -2) : formatted;
};

const modelIdOf = (model: Model | undefined): string => model?.id ?? '';

const modelNameOf = (model: Model | undefined): string => model?.name ?? modelIdOf(model);

interface ProviderModelsSectionProps {
  providerId: string;
  models: readonly Model[];
  canHideModels: boolean;
  modelCountAccessory: React.ReactNode;
}

export const ProviderModelsSection: React.FC<ProviderModelsSectionProps> = ({
  providerId,
  models,
  canHideModels,
  modelCountAccessory,
}) => {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const [modelQuery, setModelQuery] = React.useState('');
  const getModelMetadata = useConfigStore((state) => state.getModelMetadata);
  const hiddenModels = useUIStore((state) => state.hiddenModels);
  const toggleHiddenModel = useUIStore((state) => state.toggleHiddenModel);
  const hideAllModels = useUIStore((state) => state.hideAllModels);
  const showAllModels = useUIStore((state) => state.showAllModels);

  const filteredModels = rankByQuery(models, modelQuery, (model) => [
    modelNameOf(model),
    modelIdOf(model),
  ]);

  return (
    <SettingsSection
      title={t('settings.providers.page.models.title')}
      titleAccessory={modelCountAccessory}
      headerAction={canHideModels ? (
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="xs"
            className="!font-normal"
            onClick={() => {
              const allIds = models.map((model) => modelIdOf(model)).filter((id) => id.length > 0);
              hideAllModels(providerId, allIds);
            }}
          >
            {t('settings.providers.page.actions.hideAll')}
          </Button>
          <Button
            variant="outline"
            size="xs"
            className="!font-normal"
            onClick={() => showAllModels(providerId)}
          >
            {t('settings.providers.page.actions.showAll')}
          </Button>
        </div>
      ) : undefined}
      settingsItem="providers.models"
    >
      <div className="relative mb-2">
        <Icon name="search" className="absolute inset-s-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
        <Input
          value={modelQuery}
          onChange={(event) => setModelQuery(event.target.value)}
          placeholder={t('settings.providers.page.models.filterPlaceholder')}
          className="h-7 ps-8 w-full"
        />
      </div>

      {filteredModels.length === 0 ? (
        <p className="typography-meta text-muted-foreground py-4 text-center">{t('settings.providers.page.models.noModelsMatchFilter')}</p>
      ) : (
        <div className="divide-y divide-[var(--surface-subtle)]">
          {filteredModels.map((model) => {
            const modelId = modelIdOf(model);
            const modelName = modelNameOf(model);
            const metadata = modelId ? getModelMetadata(providerId, modelId) : undefined;
            const isHidden = canHideModels && hiddenModels.some(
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
                    onClick={() => toggleHiddenModel(providerId, modelId)}
                    className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-[var(--interactive-hover)]/50"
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
