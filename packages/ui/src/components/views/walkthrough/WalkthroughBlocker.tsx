import { useCallback, useState } from 'react';
import { Icon } from '@/components/icon/Icon';
import { ModelSelector } from '@/components/sections/agents/ModelSelector';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useCallableModelProviders } from '@/hooks/useCallableModelProviders';
import { useI18n } from '@/lib/i18n';
import { requestOpenCodeTrust } from '@/lib/opencodeTrust';
import { useConfigStore } from '@/stores/useConfigStore';
import { updateDesktopSettings } from '@/lib/persistence';
import type { WalkthroughBlockedState, WalkthroughModel } from '@/lib/walkthrough/types';
import { useWalkthroughBlockedText } from './useWalkthroughBlockedText';

interface WalkthroughBlockerProps {
  reason: WalkthroughBlockedState;
  model?: WalkthroughModel;
  directory?: string | undefined;
  requiredChars?: number;
  availableChars?: number;
  onRetry: () => void;
  onModelSaved: () => void;
}

export const WalkthroughBlocker = ({
  reason,
  model,
  directory,
  requiredChars,
  availableChars,
  onRetry,
  onModelSaved,
}: WalkthroughBlockerProps) => {
  const { t } = useI18n();
  const modelsMetadata = useConfigStore((state) => state.modelsMetadata);
  const [saving, setSaving] = useState(false);

  const canChooseModel = reason === 'context-too-small'
    || reason === 'structured-output-unsupported'
    || reason === 'output-exhausted';
  const providers = useCallableModelProviders(canChooseModel);

  const handleModelChange = useCallback(
    async (providerId: string, modelId: string) => {
      if (!providerId || !modelId || saving) return;
      const value = `${providerId}/${modelId}`;
      setSaving(true);
      try {
        const { ok } = await updateDesktopSettings({ walkthroughModelOverride: value, walkthroughModelVariant: '' });
        if (ok) onModelSaved();
        else toast.error(t('settings.common.status.saveFailed'));
      } catch (error) {
        console.warn('Failed to save small model override:', error);
        toast.error(t('settings.common.status.saveFailed'));
      } finally {
        setSaving(false);
      }
    },
    [onModelSaved, saving, t]
  );

  const handleTrustReview = useCallback(async () => {
    if (!directory) return;
    if (await requestOpenCodeTrust(directory, { deliberate: true })) onRetry();
  }, [directory, onRetry]);

  const isStructuredOutputCapable = useCallback(
    (providerId: string, modelId: string) =>
      modelsMetadata.get(`${providerId}/${modelId}`)?.structured_output !== false,
    [modelsMetadata]
  );

  const text = useWalkthroughBlockedText({ reason, model, directory, requiredChars, availableChars });

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <Icon
        name={reason === 'empty-diff' || reason === 'only-generated' ? 'information' : 'error-warning'}
        className="size-6 text-muted-foreground"
      />
      <h3 className="typography-ui-label font-semibold text-foreground">{text.title}</h3>
      <p className="typography-meta max-w-md text-muted-foreground">{text.description}</p>

      {reason === 'trust-required' && directory && (
        <Button type="button" variant="outline" size="sm" onClick={() => void handleTrustReview()}>
          {t('chat.trustPaused.action')}
        </Button>
      )}

      {canChooseModel && (
        <div className="flex flex-col items-center gap-2 pt-2">
          <span className="typography-micro text-muted-foreground">
            {t('walkthrough.blocked.chooseModel')}
          </span>
          <ModelSelector
            providerId={model?.providerID ?? ''}
            modelId={model?.modelID ?? ''}
            onChange={(providerId, modelId) => {
              void handleModelChange(providerId, modelId);
            }}
            allowedProviderIds={providers ?? []}
            isModelAllowed={isStructuredOutputCapable}
            triggerTooltip={t('contextTooltips.panel.chooseWalkthroughModel')}
          />
        </div>
      )}

      {(reason === 'empty-diff' || reason === 'only-generated' || reason === 'server-unsupported') && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              {t('walkthrough.action.refresh')}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>{t('contextTooltips.walkthrough.checkAgain')}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
};
