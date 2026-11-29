import { describe, expect, test } from 'bun:test';
import {
  isHiddenVexonProviderId,
  isVexonProviderId,
  vexonGroupLabel,
  VEXON_GROUP_LABELS,
  VEXON_PROVIDER_IDS,
} from './vexon-providers';
import { vexonProviderPageState } from './vexon-provider-page';

describe('Vexon preset providers', () => {
  test('every preset id is a Vexon provider', () => {
    for (const providerID of VEXON_PROVIDER_IDS) {
      expect(isVexonProviderId(providerID)).toBe(true);
    }
  });

  test('a provider the user made is not locked', () => {
    expect(isVexonProviderId('anthropic')).toBe(false);
    expect(isVexonProviderId('my-llm')).toBe(false);
    expect(isVexonProviderId('')).toBe(false);
    expect(isVexonProviderId(null)).toBe(false);
    expect(isVexonProviderId(undefined)).toBe(false);
  });

  test('a dynamic Vexon group the gateway adds later is locked too', () => {
    // The gateway can hand out groups the app does not know yet; they get a
    // `vexon-` id and must be locked the same way.
    expect(isVexonProviderId('vexon-mistral')).toBe(true);
  });

  test('the label names the group, and an unknown group reads as its own name', () => {
    expect(vexonGroupLabel('vexon-codex')).toBe('Codex');
    expect(vexonGroupLabel('vexon-mistral')).toBe('Mistral');
    expect(vexonGroupLabel('vexon-')).toBe('vexon-');
  });

  test('every known group has a label', () => {
    for (const providerID of VEXON_PROVIDER_IDS) {
      expect(VEXON_GROUP_LABELS[providerID]).toBeTruthy();
    }
  });

  test('hides the built-in openai provider while keeping Vexon and OpenCode Zen visible', () => {
    expect(isHiddenVexonProviderId('openai')).toBe(true);
    expect(isHiddenVexonProviderId('vexon-codex')).toBe(false);
    expect(isHiddenVexonProviderId('opencode')).toBe(false);
    expect(isHiddenVexonProviderId('')).toBe(false);
    expect(isHiddenVexonProviderId(null)).toBe(false);
    expect(isHiddenVexonProviderId(undefined)).toBe(false);
  });
});

describe('the locked state of a provider page', () => {
  test('a Vexon preset cannot be edited and keeps its models visible', () => {
    const state = vexonProviderPageState({
      providerId: 'vexon-codex',
      isConfigDefinedCustomProvider: true,
      isSettingsOnlyProvider: false,
    });
    expect(state.locked).toBe(true);
    expect(state.isEditableCustomProvider).toBe(false);
    expect(state.canHideModels).toBe(false);
  });

  test('a custom provider the user made stays editable and removable', () => {
    const state = vexonProviderPageState({
      providerId: 'my-llm',
      isConfigDefinedCustomProvider: true,
      isSettingsOnlyProvider: false,
    });
    expect(state.locked).toBe(false);
    expect(state.isEditableCustomProvider).toBe(true);
    expect(state.canHideModels).toBe(true);
  });

  test('a provider only the settings page lists keeps its models visible', () => {
    const state = vexonProviderPageState({
      providerId: 'my-llm',
      isConfigDefinedCustomProvider: false,
      isSettingsOnlyProvider: true,
    });
    expect(state.canHideModels).toBe(false);
  });
});
