import { describe, expect, test } from 'bun:test';
import type { Agent } from '@/lib/opencode/model';
import { dict as en } from '@/lib/i18n/messages/en';
import type { I18nKey } from '@/lib/i18n';
import { getAgentDisplayName, getCycledPrimaryAgentName, getEffortTone } from './mobileControlsUtils';

const t = (key: I18nKey) => en[key];

const agent = (name: string, mode: Agent['mode'] = 'primary'): Pick<Agent, 'name' | 'mode'> => ({ name, mode });
const agents = [agent('build'), agent('plan'), agent('incident'), agent('review'), agent('helper', 'subagent')];

describe('getCycledPrimaryAgentName', () => {
  test('without favorites cycles through every primary agent as before', () => {
    expect(getCycledPrimaryAgentName(agents, 'build')).toBe('plan');
    expect(getCycledPrimaryAgentName(agents, 'review')).toBe('build');
    expect(getCycledPrimaryAgentName(agents, 'build', -1)).toBe('review');
  });

  test('with favorites cycles through the favorites only', () => {
    const favorites = ['build', 'review'];
    expect(getCycledPrimaryAgentName(agents, 'build', 1, favorites)).toBe('review');
    expect(getCycledPrimaryAgentName(agents, 'review', 1, favorites)).toBe('build');
    expect(getCycledPrimaryAgentName(agents, 'review', -1, favorites)).toBe('build');
  });

  test('enters the favorites from an agent outside them', () => {
    expect(getCycledPrimaryAgentName(agents, 'incident', 1, ['plan', 'review'])).toBe('plan');
    expect(getCycledPrimaryAgentName(agents, 'incident', -1, ['plan', 'review'])).toBe('review');
  });

  test('a single favorite is a fixed point, and unavailable favorites are ignored', () => {
    expect(getCycledPrimaryAgentName(agents, 'plan', 1, ['plan'])).toBeNull();
    expect(getCycledPrimaryAgentName(agents, 'build', 1, ['plan'])).toBe('plan');
    expect(getCycledPrimaryAgentName(agents, 'build', 1, ['gone', 'helper'])).toBe('plan');
  });
});

describe('getAgentDisplayName', () => {
  const base = { hidden: false, request: { settings: {}, headers: {}, body: {} }, permissions: [] };
  const catalog: Agent[] = [
    { ...base, id: 'build', name: 'build', displayName: 'Race Engineer', mode: 'primary', native: true },
    { ...base, id: 'reviewer', name: 'reviewer', displayName: 'Code Reviewer', mode: 'primary' },
    { ...base, id: 'helper', name: 'helper', displayName: '', mode: 'subagent' },
  ];

  test('shows the catalog display name, not the runtime id', () => {
    expect(getAgentDisplayName(catalog, 'build', t)).toBe('Race Engineer');
    expect(getAgentDisplayName(catalog, 'reviewer', t)).toBe('Code Reviewer');
  });

  test('keeps an id the catalog does not hold, and capitalizes a blank display name', () => {
    expect(getAgentDisplayName(catalog, 'incident', t)).toBe('incident');
    expect(getAgentDisplayName(catalog, 'helper', t)).toBe('Helper');
  });

  test('defaults to the primary agent, then to the first agent', () => {
    expect(getAgentDisplayName(catalog, undefined, t)).toBe('Race Engineer');
    expect(getAgentDisplayName([catalog[2]], undefined, t)).toBe('Helper');
    expect(getAgentDisplayName([], undefined, t)).toBe('Select agent');
  });
});

describe('getEffortTone', () => {
  test('only the default level, or no level, stays grey', () => {
    expect(getEffortTone(undefined)).toBe('default');
    expect(getEffortTone('default')).toBe('default');
    expect(getEffortTone('Default')).toBe('default');
  });

  test('tints each OpenCode level by how hard it thinks', () => {
    for (const level of ['none', 'minimal', 'low', 'thinking']) expect(getEffortTone(level)).toBe('info');
    for (const level of ['medium', 'High']) expect(getEffortTone(level)).toBe('warning');
    for (const level of ['xhigh', 'max']) expect(getEffortTone(level)).toBe('error');
  });

  test('an unknown level reads as info', () => {
    expect(getEffortTone('turbo')).toBe('info');
    expect(getEffortTone('8000')).toBe('info');
  });
});
