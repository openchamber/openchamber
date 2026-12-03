import { describe, expect, it } from 'vitest';

import { readOnlyAgentRules } from './agent-session.js';

// OpenCode evaluates session rules after the agent's own, last match wins (core permission/policy.ts).
const glob = (pattern) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 's');
const evaluate = (agentRules, sessionRules, action, resource) => [...agentRules, ...sessionRules]
  .findLast((rule) => glob(rule.action).test(action) && glob(rule.resource).test(resource))?.effect ?? 'ask';

const BUILD = [
  { action: '*', resource: '*', effect: 'allow' },
  { action: 'read', resource: '*', effect: 'allow' },
  { action: 'read', resource: '*.env', effect: 'ask' },
  { action: 'read', resource: '*.env.*', effect: 'ask' },
  { action: 'read', resource: '*.env.example', effect: 'allow' },
];

describe('read-only agent rules', () => {
  it('lets the agent read what its own rules allow, closes what they ask about, and denies every other tool', () => {
    const session = readOnlyAgentRules(BUILD, []);
    expect(evaluate(BUILD, session, 'read', 'src/app.ts')).toBe('allow');
    expect(evaluate(BUILD, session, 'read', '.env')).toBe('deny');
    expect(evaluate(BUILD, session, 'read', '.env.local')).toBe('deny');
    expect(evaluate(BUILD, session, 'read', '.env.example')).toBe('allow');
    for (const action of ['edit', 'shell', 'webfetch', 'subagent', 'github_create_issue']) expect(evaluate(BUILD, session, action, '*')).toBe('deny');
  });

  it('keeps a restriction the agent gives through a wildcard action, and the answer tool when asked for', () => {
    const agent = [{ action: '*', resource: '*', effect: 'allow' }, { action: '*', resource: 'secrets/*', effect: 'deny' }];
    const session = readOnlyAgentRules(agent, ['openchamber_workflow_answer']);
    expect(evaluate(agent, session, 'grep', 'secrets/key.pem')).toBe('deny');
    expect(evaluate(agent, session, 'glob', 'src/*')).toBe('allow');
    expect(evaluate(agent, session, 'openchamber_workflow_answer', '*')).toBe('allow');
  });
});
