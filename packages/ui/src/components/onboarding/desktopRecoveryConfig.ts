import { redactSensitiveUrl } from '@/lib/desktopHosts';
import type { I18nKey } from '@/lib/i18n';

export type RecoveryVariant =
  | 'local-unavailable'
  | 'remote-unreachable'
  | 'remote-incompatible'
  | 'remote-wrong-service'
  | 'remote-missing'
  | 'missing-default-host';

export type DesktopRecoveryConfig = {
  title: string;
  description: string;
  titleKey: I18nKey;
  descriptionKey: I18nKey;
  descriptionParams?: Record<string, string>;
  iconKey: 'local' | 'remote';
  showRetry: boolean;
  retryLabel?: string;
  retryLabelKey?: I18nKey;
  showUseLocal: boolean;
  showUseRemote: boolean;
  useLocalLabel: string;
  useLocalLabelKey: I18nKey;
  useRemoteLabel: string;
  useRemoteLabelKey: I18nKey;
};

function formatHostDisplay(hostLabel?: string, hostUrl?: string): string | undefined {
  if (hostLabel?.trim()) return redactSensitiveUrl(hostLabel.trim());
  if (hostUrl) return redactSensitiveUrl(hostUrl);
  return undefined;
}

export function getDesktopRecoveryConfig(
  variant: RecoveryVariant,
  hostLabel?: string,
  hostUrl?: string,
): DesktopRecoveryConfig {
  switch (variant) {
    case 'local-unavailable':
      return {
        title: 'Local OpenCode Unavailable',
        description: 'OpenCode CLI could not be started or is not installed. Install OpenCode or connect to a remote server instead.',
        titleKey: 'onboarding.desktopRecovery.localUnavailable.title',
        descriptionKey: 'onboarding.desktopRecovery.localUnavailable.description',
        iconKey: 'local',
        showRetry: true,
        retryLabel: 'Retry Local',
        retryLabelKey: 'onboarding.desktopRecovery.localUnavailable.retry',
        showUseLocal: true,
        showUseRemote: true,
        useLocalLabel: 'Set Up Local',
        useLocalLabelKey: 'onboarding.desktopRecovery.localUnavailable.useLocal',
        useRemoteLabel: 'Use Remote',
        useRemoteLabelKey: 'onboarding.desktopRecovery.common.useRemote',
      };

    case 'remote-missing':
      return {
        title: 'No Default Connection',
        description: 'Your saved default connection could not be found. Choose how you want to connect.',
        titleKey: 'onboarding.desktopRecovery.noDefaultConnection.title',
        descriptionKey: 'onboarding.desktopRecovery.noDefaultConnection.description',
        iconKey: 'local',
        showRetry: false,
        showUseLocal: true,
        showUseRemote: true,
        useLocalLabel: 'Use Local',
        useLocalLabelKey: 'onboarding.desktopRecovery.common.useLocal',
        useRemoteLabel: 'Use Remote',
        useRemoteLabelKey: 'onboarding.desktopRecovery.common.useRemote',
      };

    case 'remote-unreachable': {
      const host = formatHostDisplay(hostLabel, hostUrl);
      return {
        title: 'Remote Server Unreachable',
        description: `Could not connect to "${host || 'the remote server'}". Check your network connection and verify the server address.`,
        titleKey: 'onboarding.desktopRecovery.remoteUnreachable.title',
        descriptionKey: 'onboarding.desktopRecovery.remoteUnreachable.description',
        descriptionParams: host ? { host } : undefined,
        iconKey: 'remote',
        showRetry: true,
        retryLabel: 'Retry Connection',
        retryLabelKey: 'onboarding.desktopRecovery.remoteUnreachable.retry',
        showUseLocal: true,
        showUseRemote: true,
        useLocalLabel: 'Use Local',
        useLocalLabelKey: 'onboarding.desktopRecovery.common.useLocal',
        useRemoteLabel: 'Use Remote',
        useRemoteLabelKey: 'onboarding.desktopRecovery.common.useRemote',
      };
    }

    case 'remote-wrong-service': {
      const host = formatHostDisplay(hostLabel, hostUrl);
      return {
        title: 'Incompatible Server',
        description: `The server at "${host || 'unknown'}" is not running OpenChamber. Verify the address points to an OpenChamber server.`,
        titleKey: 'onboarding.desktopRecovery.incompatibleServer.title',
        descriptionKey: 'onboarding.desktopRecovery.incompatibleServer.description',
        descriptionParams: host ? { host } : undefined,
        iconKey: 'remote',
        showRetry: false,
        showUseLocal: true,
        showUseRemote: true,
        useLocalLabel: 'Use Local',
        useLocalLabelKey: 'onboarding.desktopRecovery.common.useLocal',
        useRemoteLabel: 'Use Remote',
        useRemoteLabelKey: 'onboarding.desktopRecovery.common.useRemote',
      };
    }

    case 'remote-incompatible': {
      const host = formatHostDisplay(hostLabel, hostUrl);
      return {
        title: 'Server Update Required',
        description: `The OpenChamber server at "${host || 'unknown'}" is not compatible with this app version. Update OpenChamber on the server, then try again.`,
        titleKey: 'onboarding.desktopRecovery.remoteIncompatible.title',
        descriptionKey: 'onboarding.desktopRecovery.remoteIncompatible.description',
        descriptionParams: host ? { host } : undefined,
        iconKey: 'remote',
        showRetry: true,
        retryLabel: 'Retry Connection',
        retryLabelKey: 'onboarding.desktopRecovery.remoteUnreachable.retry',
        showUseLocal: true,
        showUseRemote: true,
        useLocalLabel: 'Use Local',
        useLocalLabelKey: 'onboarding.desktopRecovery.common.useLocal',
        useRemoteLabel: 'Use Remote',
        useRemoteLabelKey: 'onboarding.desktopRecovery.common.useRemote',
      };
    }

    case 'missing-default-host':
      return {
        title: 'No Default Connection',
        description: 'Your saved default connection could not be found. Choose how you want to connect.',
        titleKey: 'onboarding.desktopRecovery.noDefaultConnection.title',
        descriptionKey: 'onboarding.desktopRecovery.noDefaultConnection.description',
        iconKey: 'local',
        showRetry: false,
        showUseLocal: true,
        showUseRemote: true,
        useLocalLabel: 'Use Local',
        useLocalLabelKey: 'onboarding.desktopRecovery.common.useLocal',
        useRemoteLabel: 'Use Remote',
        useRemoteLabelKey: 'onboarding.desktopRecovery.common.useRemote',
      };

    default: {
      const exhaustive: never = variant;
      throw new Error(`Unknown recovery variant: ${exhaustive}`);
    }
  }
}
