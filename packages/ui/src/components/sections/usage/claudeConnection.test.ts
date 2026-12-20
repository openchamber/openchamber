import { expect, test } from 'bun:test';

import { hasClaudeConnection } from './claudeConnection';

const credential = { type: 'credential' as const, id: 'cred_1', label: 'Login', method: 'oauth' as const };
const integration = (id: string, connected: boolean) => ({ id, connections: connected ? [credential] : [] });

test('the Claude Code sign-in hint is for people who connected a Claude provider', () => {
  expect(hasClaudeConnection([integration('github-copilot', true), integration('claude-agent', false), integration('anthropic', false)])).toBe(false);
  for (const id of ['claude-agent', 'anthropic', 'claude', 'claude-code']) {
    expect(hasClaudeConnection([integration('github-copilot', true), integration(id, true)])).toBe(true);
  }
});
