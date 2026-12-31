import { describe, expect, test } from 'bun:test';
import { getDesktopRecoveryConfig } from './desktopRecoveryConfig';

describe('getDesktopRecoveryConfig', () => {
  test('remote-unreachable exposes both actions + retry', () => {
    const config = getDesktopRecoveryConfig('remote-unreachable', 'https://example.com:4096');

    expect(config.titleKey).toBe('onboarding.desktopRecovery.remoteUnreachable.title');
    expect(config.descriptionKey).toBe('onboarding.desktopRecovery.remoteUnreachable.description');
    expect(config.iconKey).toBe('remote');
    expect(config.showRetry).toBe(true);
    expect(config.retryLabelKey).toBe('onboarding.desktopRecovery.remoteUnreachable.retry');
    expect(config.showUseLocal).toBe(true);
    expect(config.showUseRemote).toBe(true);
    expect(config.useLocalLabelKey).toBe('onboarding.desktopRecovery.common.useLocal');
    expect(config.useRemoteLabelKey).toBe('onboarding.desktopRecovery.common.useRemote');
  });

  test('remote-wrong-service exposes both actions and no retry', () => {
    const config = getDesktopRecoveryConfig('remote-wrong-service', 'https://wrong.example.com');

    expect(config.titleKey).toBe('onboarding.desktopRecovery.incompatibleServer.title');
    expect(config.descriptionKey).toBe('onboarding.desktopRecovery.incompatibleServer.description');
    expect(config.iconKey).toBe('remote');
    expect(config.showRetry).toBe(false);
    expect(config.retryLabelKey).toBe(undefined);
    expect(config.showUseLocal).toBe(true);
    expect(config.showUseRemote).toBe(true);
    expect(config.useLocalLabelKey).toBe('onboarding.desktopRecovery.common.useLocal');
    expect(config.useRemoteLabelKey).toBe('onboarding.desktopRecovery.common.useRemote');
  });

  test('remote-incompatible exposes retry and both actions', () => {
    const config = getDesktopRecoveryConfig('remote-incompatible', 'https://old.example');

    expect(config.showRetry).toBe(true);
    expect(config.showUseLocal).toBe(true);
    expect(config.showUseRemote).toBe(true);
    expect(config.titleKey).toBe('onboarding.desktopRecovery.remoteIncompatible.title');
  });

  test('remote-missing behaves like chooser-with-context', () => {
    const config = getDesktopRecoveryConfig('remote-missing');

    expect(config.titleKey).toBe('onboarding.desktopRecovery.noDefaultConnection.title');
    expect(config.descriptionKey).toBe('onboarding.desktopRecovery.noDefaultConnection.description');
    expect(config.iconKey).toBe('local');
    expect(config.showRetry).toBe(false);
    expect(config.retryLabelKey).toBe(undefined);
    expect(config.showUseLocal).toBe(true);
    expect(config.showUseRemote).toBe(true);
    expect(config.useLocalLabelKey).toBe('onboarding.desktopRecovery.common.useLocal');
    expect(config.useRemoteLabelKey).toBe('onboarding.desktopRecovery.common.useRemote');
  });

  test('remote-unreachable description redacts sensitive query params in URL', () => {
    const config = getDesktopRecoveryConfig(
      'remote-unreachable',
      'https://example.com:4096?token=super-secret&auth=abc123',
    );
    const host = config.descriptionParams?.host ?? '';

    expect(host).not.toContain('super-secret');
    expect(host).not.toContain('abc123');
    expect(host).toContain('REDACTED');
    expect(host).toContain('example.com');
  });

  test('remote-wrong-service description redacts sensitive query params in URL', () => {
    const config = getDesktopRecoveryConfig(
      'remote-wrong-service',
      'https://wrong.example.com?api_key=sk-12345&secret=mysecret',
    );
    const host = config.descriptionParams?.host ?? '';

    expect(host).not.toContain('sk-12345');
    expect(host).not.toContain('mysecret');
    expect(host).toContain('REDACTED');
    expect(host).toContain('wrong.example.com');
  });

  test('remote-missing description does not reference host URL', () => {
    const config = getDesktopRecoveryConfig('remote-missing', 'https://example.com?token=secret');

    expect(config.descriptionParams).toBe(undefined);
  });

  test('remote-unreachable redacts embedded credentials in URL', () => {
    const config = getDesktopRecoveryConfig('remote-unreachable', 'https://admin:s3cret@example.com:4096');
    const host = config.descriptionParams?.host ?? '';

    expect(host).not.toContain('admin');
    expect(host).not.toContain('s3cret');
    expect(host).toContain('example.com');
  });

  test('remote variants pass no host param when no host info', () => {
    expect(getDesktopRecoveryConfig('remote-unreachable').descriptionParams).toBe(undefined);
    expect(getDesktopRecoveryConfig('remote-wrong-service').descriptionParams).toBe(undefined);
  });
});
