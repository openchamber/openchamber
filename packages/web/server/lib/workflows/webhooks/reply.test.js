import { describe, expect, it } from 'vitest';

import { webhookReplyTarget } from './reply.js';

const triggered = (provider, body) => ({ fromTrigger: true, args: { trigger: { kind: 'webhook', provider, event: 'x', body } } });
const repository = { full_name: 'acme/app', html_url: 'https://github.acme.test/acme/app' };

describe('webhookReplyTarget', () => {
  it('answers a GitHub issue comment on its issue, on the repository host', () => {
    expect(webhookReplyTarget(triggered('github', { action: 'created', repository, issue: { number: 12 }, comment: { id: 1 } })))
      .toEqual({ provider: 'github', host: 'github.acme.test', owner: 'acme', repo: 'app', number: 12 });
  });

  it('answers a GitHub pull request event on the pull request', () => {
    expect(webhookReplyTarget(triggered('github', { action: 'opened', repository: { ...repository, html_url: 'https://github.com/acme/app' }, pull_request: { number: 7 } })))
      .toEqual({ provider: 'github', host: 'github.com', owner: 'acme', repo: 'app', number: 7 });
  });

  it('refuses a GitHub event that is not about an issue or pull request', () => {
    expect(() => webhookReplyTarget(triggered('github', { ref: 'refs/heads/main', repository })))
      .toThrow('This event is not about an issue or pull request');
  });

  it('answers a Linear comment on its issue and a Linear issue event on the issue', () => {
    expect(webhookReplyTarget(triggered('linear', { type: 'Comment', organizationId: 'org1', data: { id: 'c1', issueId: 'i1' } })))
      .toEqual({ provider: 'linear', workspaceId: 'org1', issueId: 'i1' });
    expect(webhookReplyTarget(triggered('linear', { type: 'Issue', organizationId: 'org1', data: { id: 'i2' } })))
      .toEqual({ provider: 'linear', workspaceId: 'org1', issueId: 'i2' });
    expect(() => webhookReplyTarget(triggered('linear', { type: 'Project', organizationId: 'org1', data: { id: 'p1' } })))
      .toThrow('not about a Linear issue');
  });

  it.each([
    ['another provider', triggered('gitlab', { project: {} })],
    ['a run no trigger started, whatever its args say', { args: triggered('github', { repository, issue: { number: 1 } }).args }],
    ['a cron run', { fromTrigger: true, args: { trigger: { kind: 'cron' } } }],
  ])('refuses %s', (_, run) => {
    expect(() => webhookReplyTarget(run)).toThrow('reply() works only in a run started by a GitHub or Linear webhook');
  });
});
