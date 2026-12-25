import { redactSensitiveUrl } from '@/lib/desktopHosts';
import type { I18nKey } from '@/lib/i18n';

export type RecoveryVariant =
  | 'remote-unreachable'
  | 'remote-incompatible'
  | 'remote-wrong-service'
  | 'remote-missing';

export type DesktopRecoveryConfig = {
  titleKey: I18nKey;
  descriptionKey: I18nKey;
  descriptionParams?: Record<string, string>;
  iconKey: 'local' | 'remote';
  showRetry: boolean;
  retryLabelKey?: I18nKey;
  showUseLocal: boolean;
  showUseRemote: boolean;
  useLocalLabelKey: I18nKey;
  useRemoteLabelKey: I18nKey;
};

function hostParams(hostUrl?: string): Record<string, string> | undefined {
  return hostUrl ? { host: redactSensitiveUrl(hostUrl) } : undefined;
}

export function getDesktopRecoveryConfig(
  variant: RecoveryVariant,
  hostUrl?: string,
): DesktopRecoveryConfig {
  switch (variant) {
    case 'remote-missing':
      return {
        titleKey: 'onboarding.desktopRecovery.noDefaultConnection.title',
        descriptionKey: 'onboarding.desktopRecovery.noDefaultConnection.description',
        iconKey: 'local',
        showRetry: false,
        showUseLocal: true,
        showUseRemote: true,
        useLocalLabelKey: 'onboarding.desktopRecovery.common.useLocal',
        useRemoteLabelKey: 'onboarding.desktopRecovery.common.useRemote',
      };

    case 'remote-unreachable':
      return {
        titleKey: 'onboarding.desktopRecovery.remoteUnreachable.title',
        descriptionKey: 'onboarding.desktopRecovery.remoteUnreachable.description',
        descriptionParams: hostParams(hostUrl),
        iconKey: 'remote',
        showRetry: true,
        retryLabelKey: 'onboarding.desktopRecovery.remoteUnreachable.retry',
        showUseLocal: true,
        showUseRemote: true,
        useLocalLabelKey: 'onboarding.desktopRecovery.common.useLocal',
        useRemoteLabelKey: 'onboarding.desktopRecovery.common.useRemote',
      };

    case 'remote-wrong-service':
      return {
        titleKey: 'onboarding.desktopRecovery.incompatibleServer.title',
        descriptionKey: 'onboarding.desktopRecovery.incompatibleServer.description',
        descriptionParams: hostParams(hostUrl),
        iconKey: 'remote',
        showRetry: false,
        showUseLocal: true,
        showUseRemote: true,
        useLocalLabelKey: 'onboarding.desktopRecovery.common.useLocal',
        useRemoteLabelKey: 'onboarding.desktopRecovery.common.useRemote',
      };

    case 'remote-incompatible':
      return {
        titleKey: 'onboarding.desktopRecovery.remoteIncompatible.title',
        descriptionKey: 'onboarding.desktopRecovery.remoteIncompatible.description',
        descriptionParams: hostParams(hostUrl),
        iconKey: 'remote',
        showRetry: true,
        retryLabelKey: 'onboarding.desktopRecovery.remoteUnreachable.retry',
        showUseLocal: true,
        showUseRemote: true,
        useLocalLabelKey: 'onboarding.desktopRecovery.common.useLocal',
        useRemoteLabelKey: 'onboarding.desktopRecovery.common.useRemote',
      };

    default: {
      const exhaustive: never = variant;
      throw new Error(`Unknown recovery variant: ${exhaustive}`);
    }
  }
}
