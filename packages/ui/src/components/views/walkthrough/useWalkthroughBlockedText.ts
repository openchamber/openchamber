import { useI18n } from '@/lib/i18n';
import { formatDirectoryName } from '@/lib/utils';
import type { WalkthroughBlockedState, WalkthroughModel } from '@/lib/walkthrough/types';

const modelLabel = (model?: WalkthroughModel) =>
  model ? `${model.providerID}/${model.modelID}` : '';

export const useWalkthroughBlockedText = ({
  reason,
  model,
  directory,
  requiredChars,
  availableChars,
}: {
  reason: WalkthroughBlockedState;
  model?: WalkthroughModel;
  directory?: string | undefined;
  requiredChars?: number;
  availableChars?: number;
}) => {
  const { t } = useI18n();
  const label = modelLabel(model);

  const description = () => {
    if (reason === 'no-model') return t('walkthrough.blocked.noModel.description');
    if (reason === 'trust-required') return t('walkthrough.blocked.trustRequired.description', { directory: formatDirectoryName(directory) });
    if (reason === 'empty-diff') return t('walkthrough.blocked.emptyDiff.description');
    if (reason === 'only-generated') return t('walkthrough.blocked.onlyGenerated.description');
    if (reason === 'server-unsupported') return t('walkthrough.blocked.serverUnsupported.description');
    if (reason === 'output-exhausted') {
      return label
        ? t('walkthrough.blocked.outputExhausted.description', { model: label })
        : t('walkthrough.blocked.outputExhausted.descriptionUnknownModel');
    }
    if (reason === 'structured-output-unsupported') {
      return label
        ? t('walkthrough.blocked.structuredOutput.description', { model: label })
        : t('walkthrough.blocked.structuredOutput.descriptionUnknownModel');
    }
    if (label && requiredChars === undefined) {
      return t('walkthrough.blocked.contextTooSmall.descriptionRefused', { model: label });
    }
    const required = Math.ceil((requiredChars ?? 0) / 1000);
    const available = Math.ceil((availableChars ?? 0) / 1000);
    return label
      ? t('walkthrough.blocked.contextTooSmall.description', { model: label, required, available })
      : t('walkthrough.blocked.contextTooSmall.descriptionUnknownModel', { required, available });
  };

  const title = () => {
    if (reason === 'no-model') return t('walkthrough.blocked.noModel.title');
    if (reason === 'trust-required') return t('walkthrough.blocked.trustRequired.title');
    if (reason === 'empty-diff') return t('walkthrough.blocked.emptyDiff.title');
    if (reason === 'only-generated') return t('walkthrough.blocked.onlyGenerated.title');
    if (reason === 'server-unsupported') return t('walkthrough.blocked.serverUnsupported.title');
    if (reason === 'output-exhausted') return t('walkthrough.blocked.outputExhausted.title');
    if (reason === 'structured-output-unsupported') return t('walkthrough.blocked.structuredOutput.title');
    return t('walkthrough.blocked.contextTooSmall.title');
  };

  return { title: title(), description: description() };
};
