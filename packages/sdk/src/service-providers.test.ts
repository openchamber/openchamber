import { describe, expect, test } from 'bun:test';

import { browserProviderResultSchema, notificationsProviderSchemasV1, quotaProviderSchemasV1, sourceControlProviderSchemasV1, trackerProviderSchemasV1 } from './service-provider-schemas.ts';
import {
  BROWSER_CONTROL_ACTIONS,
  GUEST_NOTIFICATION_KINDS,
  NOTIFICATIONS_OUTBOUND_PATH,
  NOTIFICATIONS_PROVIDER_METHODS,
  NotificationsOutboundError,
  OPENCHAMBER_HOST_CALLBACK_URL,
  createNotificationsOutbound,
  isNotificationsProviderMethod,
  notificationsProviderTimeoutMs,
  readNotificationsProviderRequest,
  SOURCE_CONTROL_OUTBOUND_PATH,
  SOURCE_CONTROL_PROVIDER_METHODS,
  SourceControlForgeError,
  createSourceControlForge,
  isBrowserControlAction,
  isSourceControlProviderMethod,
  readBrowserProviderRequest,
  readSourceControlProviderRequest,
  sourceControlProviderTimeoutMs,
  TRACKER_OUTBOUND_PATH,
  TRACKER_PROVIDER_METHODS,
  TRACKER_PROVIDER_WRITE_METHODS,
  TrackerOutboundError,
  createTrackerOutbound,
  isTrackerProviderMethod,
  isTrackerProviderWriteMethod,
  readTrackerProviderRequest,
  trackerProviderTimeoutMs,
  QUOTA_PROVIDER_METHODS,
  isQuotaProviderMethod,
  readQuotaProviderRequest,
} from './service-providers.ts';
import type { SourceControlMutationResult, SourceControlReconcileData } from './service-providers.ts';

describe('browser provider contract', () => {
  test('reads the body the host posts and refuses anything else', () => {
    const body = JSON.stringify({ requestId: 'req-1', action: 'browser.click', parameters: { selector: '#save' } });
    expect(readBrowserProviderRequest(body)).toEqual({
      requestId: 'req-1',
      action: 'browser.click',
      parameters: { selector: '#save' },
      context: { directory: null, sessionId: null },
    });
    const scoped = JSON.stringify({ requestId: 'req-2', action: 'browser.back', parameters: {}, context: { directory: '/repo', sessionId: 'ses_1' } });
    expect(readBrowserProviderRequest(scoped)?.context).toEqual({ directory: '/repo', sessionId: 'ses_1' });
    const select = JSON.stringify({ requestId: 'req-4', action: 'browser.select', parameters: { selector: '#country', label: 'Canada' } });
    expect(readBrowserProviderRequest(select)).toMatchObject({
      requestId: 'req-4',
      action: 'browser.select',
      parameters: { selector: '#country', label: 'Canada' },
    });
    const halfScoped = JSON.stringify({ requestId: 'req-3', action: 'browser.back', parameters: {}, context: { directory: '', sessionId: 7 } });
    expect(readBrowserProviderRequest(halfScoped)?.context).toEqual({ directory: null, sessionId: null });

    expect(readBrowserProviderRequest('not json')).toBeNull();
    expect(readBrowserProviderRequest('null')).toBeNull();
    expect(readBrowserProviderRequest(JSON.stringify({ requestId: '', action: 'browser.click', parameters: {} }))).toBeNull();
    expect(readBrowserProviderRequest(JSON.stringify({ requestId: 'r', action: 'browser.explode', parameters: {} }))).toBeNull();
    expect(readBrowserProviderRequest(JSON.stringify({ requestId: 'r', action: 'browser.back' }))).toBeNull();
  });

  test('the action list is the tool\'s twelve browser actions', () => {
    expect(BROWSER_CONTROL_ACTIONS).toHaveLength(12);
    expect(BROWSER_CONTROL_ACTIONS).toContain('browser.select');
    expect(BROWSER_CONTROL_ACTIONS).toContain('browser.close');
    expect(isBrowserControlAction('browser.snapshot')).toBe(true);
    expect(isBrowserControlAction('browser.close')).toBe(true);
    expect(isBrowserControlAction('projects.list')).toBe(false);
  });

  test('the host accepts ok/data and ok/error answers only', () => {
    expect(browserProviderResultSchema.safeParse({ ok: true, data: { url: 'http://a/' } }).success).toBe(true);
    expect(browserProviderResultSchema.safeParse({ ok: false, error: 'No element matches #x' }).success).toBe(true);
    expect(browserProviderResultSchema.safeParse({ ok: true }).success).toBe(false);
    expect(browserProviderResultSchema.safeParse({ ok: false, error: '' }).success).toBe(false);
    expect(browserProviderResultSchema.safeParse({ data: {} }).success).toBe(false);
  });
});

describe('source-control provider contract', () => {
  const session = { instance: 'https://tea.example.com', handle: 'h-1', user: { id: 7, login: 'mona' } };
  const call = <T,>(patch?: T) => JSON.stringify({
    v: 1, requestId: 'req-1', method: 'listIssues', provider: 'ext-teahouse', session, input: { directory: '/repo', remote: 'origin', page: 1 }, ...patch,
  });

  test('reads the body the host posts and refuses anything else', () => {
    expect(readSourceControlProviderRequest(call())).toEqual({
      v: 1, requestId: 'req-1', method: 'listIssues', provider: 'ext-teahouse', session, input: { directory: '/repo', remote: 'origin', page: 1 },
    });
    expect(readSourceControlProviderRequest(call({ method: 'auth.verify', session: { ...session, user: null }, input: {} }))?.session?.user).toBeNull();
    expect(readSourceControlProviderRequest(call({ method: 'auth.status', session: { ...session, user: null }, input: {} }))?.session)
      .toEqual({ ...session, user: null });
    expect(readSourceControlProviderRequest(call({ session: null }))?.session).toBeNull();

    expect(readSourceControlProviderRequest('not json')).toBeNull();
    expect(readSourceControlProviderRequest('[]')).toBeNull();
    expect(readSourceControlProviderRequest(call({ v: 2 }))).toBeNull();
    expect(readSourceControlProviderRequest(call({ method: 'readUpload' }))).toBeNull();
    expect(readSourceControlProviderRequest(call({ provider: '' }))).toBeNull();
    expect(readSourceControlProviderRequest(call({ requestId: '' }))).toBeNull();
    expect(readSourceControlProviderRequest(call({ input: [] }))).toBeNull();
    expect(readSourceControlProviderRequest(call({ session: { ...session, handle: '' } }))).toBeNull();
  });

  test('forwards the auth hooks, the sixteen reads and the three mutation steps, each with its deadline', () => {
    expect(SOURCE_CONTROL_PROVIDER_METHODS.filter((method) => !method.includes('.'))).toHaveLength(16);
    expect(SOURCE_CONTROL_PROVIDER_METHODS).toHaveLength(22);
    expect(isSourceControlProviderMethod('mutation.perform')).toBe(true);
    expect(isSourceControlProviderMethod('references')).toBe(false);
    expect(sourceControlProviderTimeoutMs('changeRequestStatus')).toBe(12_000);
    expect(sourceControlProviderTimeoutMs('listIssues')).toBe(20_000);
    expect(sourceControlProviderTimeoutMs('mutation.reconcile')).toBe(30_000);
    expect(sourceControlProviderTimeoutMs('auth.probe')).toBe(15_000);
    expect(sourceControlProviderTimeoutMs('auth.status')).toBe(15_000);
  });

  test('the forge helper posts to the callback listener with the handle and relays any forge status', async () => {
    const seen: Array<{ url: string; authorization: string | null; body: string }> = [];
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      async fetch(request) {
        const body = await request.text();
        seen.push({ url: new URL(request.url).pathname, authorization: request.headers.get('authorization'), body });
        if (request.headers.get('authorization') === 'Bearer expired') {
          return Response.json({ error: { message: 'This call has ended', code: 'HANDLE_EXPIRED' } }, { status: 403 });
        }
        return Response.json({ status: 401, headers: { 'content-type': 'application/json', bogus: 3 }, body: '{"message":"token is invalid"}' });
      },
    });
    try {
      expect(() => createSourceControlForge({ env: {} })).toThrow(OPENCHAMBER_HOST_CALLBACK_URL);
      const forge = createSourceControlForge({ env: { [OPENCHAMBER_HOST_CALLBACK_URL]: `http://127.0.0.1:${server.port}/` } });
      const answer = await forge.request('h-1', { method: 'GET', path: '/api/v1/user', query: { limit: '1' } });
      expect(answer).toEqual({ status: 401, headers: { 'content-type': 'application/json' }, body: '{"message":"token is invalid"}' });
      expect(seen[0]).toEqual({
        url: SOURCE_CONTROL_OUTBOUND_PATH,
        authorization: 'Bearer h-1',
        body: JSON.stringify({ method: 'GET', path: '/api/v1/user', query: { limit: '1' } }),
      });
      const refused = await forge.request('expired', { method: 'GET', path: '/api/v1/user' }).catch((error: Error) => error);
      expect(refused).toBeInstanceOf(SourceControlForgeError);
      expect(refused).toMatchObject({ code: 'HANDLE_EXPIRED', status: 403, message: 'This call has ended' });
    } finally {
      server.stop(true);
    }
    const down = createSourceControlForge({ env: { [OPENCHAMBER_HOST_CALLBACK_URL]: `http://127.0.0.1:${server.port}` } });
    expect(await down.request('h', { method: 'GET', path: '/' }).catch((error: SourceControlForgeError) => error.code)).toBe('HOST_UNAVAILABLE');
  });

  const schemas = sourceControlProviderSchemasV1;
  const target = { repositoryId: 'repo-1', bindingRevision: 1, primaryRemote: 'origin', project: { id: '1', owner: 'mona', name: 'tea' }, number: 3 };

  test('the host checks the envelope of every answer', () => {
    expect(schemas.envelope.safeParse({ ok: true, data: [] }).success).toBe(true);
    expect(schemas.envelope.safeParse({ ok: false, error: { message: 'Not found', status: 404, code: 'NOT_FOUND' } }).success).toBe(true);
    expect(schemas.envelope.safeParse({ ok: false, error: { message: 'x', status: 200 } }).success).toBe(false);
    expect(schemas.envelope.safeParse({ ok: false, error: { message: 'x', code: 'lower' } }).success).toBe(false);
    expect(schemas.envelope.safeParse({ ok: false, error: { message: 'x'.repeat(2_001) } }).success).toBe(false);
    expect(schemas.envelope.safeParse({ ok: true }).success).toBe(false);
  });

  test('answers the host acts on are checked deeply', () => {
    for (const id of [7, Number.MAX_SAFE_INTEGER, 'member:mona', '0007', '90071992547409931234567', ' member:mona ', 'x'.repeat(256)]) {
      const user = { id, login: 'mona' };
      expect(schemas.data['auth.verify'].parse({ user }).user).toEqual(user);
      expect(schemas.data['auth.status'].parse({ user }).user).toEqual(user);
      expect(readSourceControlProviderRequest(call({ session: { ...session, user } }))?.session?.user).toEqual(user);
    }
    for (const id of ['', 'x'.repeat(257), 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, null, true]) {
      const user = { id, login: 'mona' };
      expect(schemas.data['auth.verify'].safeParse({ user }).success).toBe(false);
      expect(schemas.data['auth.status'].safeParse({ user }).success).toBe(false);
      expect(readSourceControlProviderRequest(call({ session: { ...session, user } }))).toBeNull();
    }
    expect(schemas.data['auth.status'].safeParse({ user: null }).success).toBe(true);
    expect(schemas.data['auth.status'].safeParse({}).success).toBe(false);
    expect(schemas.data['auth.probe'].safeParse({ supported: true, version: '1.22.0' }).success).toBe(true);

    const head = schemas.data.readChangeRequestHead.safeParse({
      project: { id: '1', owner: 'mona', name: 'tea' }, headSha: 'A'.repeat(40), headBranch: 'feature', headOwner: 'mona',
    });
    expect(head.success && head.data.headSha).toBe('a'.repeat(40));
    expect(schemas.data.readChangeRequestHead.safeParse({
      project: { id: '1', owner: 'mona', name: 'tea' }, headSha: 'abc', headBranch: 'feature', headOwner: 'mona',
    }).success).toBe(false);

    const source = {
      sourceProject: { id: '2', owner: 'fork', name: 'tea' }, targetProject: { id: '1', owner: 'mona', name: 'tea' },
      classification: 'contributor-fork', headSha: 'b'.repeat(40), headRef: 'refs/heads/feature', endpoint: 'https://tea.example.com/fork/tea.git',
    };
    expect(schemas.data.resolveChangeRequestSource.safeParse(source).success).toBe(true);
    expect(schemas.data.resolveChangeRequestSource.safeParse({ ...source, classification: 'mirror' }).success).toBe(false);

    expect(schemas.data['mutation.resolveTarget'].safeParse({ providerTarget: { repoId: 1 }, target }).success).toBe(true);
    expect(schemas.data['mutation.resolveTarget'].safeParse({ providerTarget: { repoId: 1 }, target: { ...target, extra: 1 } }).success).toBe(false);
    expect(schemas.data['mutation.resolveTarget'].safeParse({ providerTarget: { blob: 'x'.repeat(5_000) }, target }).success).toBe(false);
    expect(schemas.data['mutation.perform'].safeParse({ number: 4, merged: true }).success).toBe(true);
    expect(schemas.data['mutation.perform'].safeParse({ number: 4, url: 'https://x' }).success).toBe(false);
    expect(schemas.data['mutation.reconcile'].safeParse({ state: 'succeeded', result: { number: 4 } }).success).toBe(true);
    expect(schemas.data['mutation.reconcile'].safeParse({ state: 'running' }).success).toBe(false);

    const converted: SourceControlMutationResult = { number: 4, draft: true };
    const reconciled: SourceControlReconcileData = { state: 'succeeded', result: { number: 4, draft: false } };
    expect(schemas.data['mutation.perform'].parse(converted)).toEqual(converted);
    expect(schemas.data['mutation.reconcile'].parse(reconciled)).toEqual(reconciled);
    expect(schemas.mutationResult.safeParse({ number: 4, draft: true }).success).toBe(true);
    expect(schemas.data['mutation.perform'].safeParse({ number: 4, draft: 'yes' }).success).toBe(false);
    expect(schemas.data['mutation.reconcile'].safeParse({ state: 'succeeded', result: { number: 4, draft: 1 } }).success).toBe(false);

    expect(schemas.data.liveSummaries.safeParse({
      summaries: [{ owner: 'mona', repo: 'tea', number: 3, state: 'open', draft: false, title: 'T', mergeable: null, mergeableState: null, checks: null }],
      issueSummaries: [{ owner: 'mona', repo: 'tea', number: 4, title: 'I', state: 'completed' }],
    }).success).toBe(true);
    expect(schemas.data.liveSummaries.safeParse({ summaries: [], issueSummaries: [{ owner: 'mona', repo: 'tea', number: 4, title: 'I', state: 'gone' }] }).success).toBe(false);

    const project = { provider: 'ext-teahouse', instance: 'https://tea.example.com', id: '1', owner: 'mona', name: 'tea', url: 'https://tea.example.com/mona/tea' };
    const status = { identity: { provider: 'ext-teahouse', instance: 'https://tea.example.com' }, project, branch: 'feature', changeRequest: null };
    expect(schemas.data.changeRequestStatus.safeParse(status).success).toBe(true);
    expect(schemas.data.changeRequestStatus.safeParse({ ...status, changeRequest: { number: 3 } }).success).toBe(false);
    expect(schemas.data.changeRequestStatus.safeParse({ ...status, secret: 'x' }).success).toBe(false);
  });

  test('a change-based host\'s status may carry the local revision and the stack', () => {
    const project = { provider: 'ext-review', instance: 'https://review.example.com', id: 'tea', owner: 'tea', name: 'tea', url: 'https://review.example.com/q/project:tea' };
    const status = { identity: { provider: 'ext-review', instance: 'https://review.example.com' }, project, branch: 'feature', changeRequest: null };
    const localRevision = { sha: 'C'.repeat(40), changeId: `I${'a'.repeat(40)}`, uploadedAs: null };
    const parsed = schemas.data.changeRequestStatus.safeParse({ ...status, localRevision });
    expect(parsed.success && parsed.data.localRevision).toEqual({ ...localRevision, sha: 'c'.repeat(40) });
    expect(schemas.data.changeRequestStatus.safeParse({ ...status, localRevision: { ...localRevision, changeId: null, uploadedAs: 3 } }).success).toBe(true);
    expect(schemas.data.changeRequestStatus.safeParse({ ...status, localRevision: { ...localRevision, sha: 'abc' } }).success).toBe(false);
    expect(schemas.data.changeRequestStatus.safeParse({ ...status, localRevision: { ...localRevision, extra: 1 } }).success).toBe(false);

    const layer = { number: 12, title: 'Bottom', url: 'https://review.example.com/c/tea/+/12', state: 'open', draft: false, head: 'refs/changes/12/12/3' };
    const stack = { number: null, base: 'main', layers: [layer, { ...layer, number: 13, title: 'Top' }] };
    expect(schemas.data.changeRequestStatus.safeParse({ ...status, stack }).success).toBe(true);
    expect(schemas.data.changeRequestStatus.safeParse({ ...status, stack: null }).success).toBe(true);
    expect(schemas.data.changeRequestStatus.safeParse({ ...status, stack: { ...stack, layers: [{ ...layer, state: 'draft' }] } }).success).toBe(false);
    expect(schemas.data.changeRequestStatus.safeParse({ ...status, stack: { ...stack, layers: Array.from({ length: 51 }, () => layer) } }).success).toBe(false);

    // Vote labels, submit requirements and revisions ride on the context, which the UI parses itself.
    expect(schemas.data.changeRequestContext.safeParse({
      voteLabels: [{ name: 'Code-Review', values: [{ value: 2, description: 'Looks good' }], defaultValue: 0, permitted: [-1, 0, 1], blocking: false, status: 'neutral', votes: [] }],
      submitRequirements: [{ name: 'Code-Review', status: 'unsatisfied' }],
      revisions: [{ number: 1, sha: 'd'.repeat(40), createdAt: '2026-10-01T00:00:00Z', ref: 'refs/changes/12/12/1' }],
    }).success).toBe(true);
  });

  test('a change request context checks each review and keeps its siblings', () => {
    const review = { id: '301', state: 'approved', author: { login: 'octo' }, submittedAt: '2026-10-03T10:00:00Z' };
    const context = { issueComments: [{ id: '1', body: 'Still here' }] };
    const { changeRequestContext } = schemas.data;
    expect(changeRequestContext.parse({ ...context, reviews: [review] })).toEqual({ ...context, reviews: [review] });
    // Fields OpenChamber does not read still pass, including extra ones in an entry.
    const extra = { ...review, id: '302', extra: 1 };
    expect(changeRequestContext.parse({ ...context, reviews: [extra], voteLabels: [] })).toEqual({ ...context, reviews: [extra], voteLabels: [] });

    const malformed = [
      { ...review, state: 'pendingish' },
      { ...review, id: '' },
      { ...review, author: 'octo' },
    ];
    const sibling = { ...review, id: '303' };
    expect(changeRequestContext.parse({ ...context, reviews: [...malformed, sibling] })).toEqual({ ...context, reviews: [sibling] });

    const none = changeRequestContext.parse({ ...context, reviews: malformed });
    expect(none).toEqual(context);
    expect(Object.hasOwn(none, 'reviews')).toBe(false);
    expect(changeRequestContext.parse({ ...context, reviews: [] })).toEqual({ ...context, reviews: [] });
    // A roster that is not a list, or longer than the cap, is unknown; the comments beside it still answer.
    for (const reviews of ['none', { id: '301' }, Array.from({ length: 1_001 }, () => review)]) {
      const unknown = changeRequestContext.parse({ ...context, reviews });
      expect(unknown).toEqual(context);
      expect(Object.hasOwn(unknown, 'reviews')).toBe(false);
    }
  });

  test('invalid reviewer states do not discard comments or references', () => {
    const context = {
      issueComments: [{ id: '1', body: 'Still here' }],
      references: [{ kind: 'issue', number: 2, url: 'https://tea.example.com/mona/tea/issues/2', createdAt: null }],
    };
    const approved = { user: { id: '9', username: 'ann' }, state: 'approved' };
    const invalid = [{ user: { id: '9' }, state: 'approved' }, { user: { id: '10', username: 'bo' }, state: 'unknown' }];
    const { changeRequestContext } = schemas.data;
    expect(changeRequestContext.parse({ ...context, reviewerStates: [...invalid, approved] })).toEqual({
      ...context, reviewerStates: [approved],
    });
    expect(changeRequestContext.parse({ ...context, reviewerStates: invalid })).toEqual(context);
    expect(changeRequestContext.parse({ ...context, reviewerStates: 'not a list' })).toEqual(context);
  });

  test('reads the UI parses itself pass as any JSON object or array', () => {
    expect(schemas.data.listIssues.safeParse({ items: [], page: 1, hasMore: false }).success).toBe(true);
    expect(schemas.data.projectBranches.safeParse(['main']).success).toBe(true);
    expect(schemas.data.listIssues.safeParse('items').success).toBe(false);
    expect(schemas.data.listIssues.safeParse(null).success).toBe(false);
  });

  test('a timeline reference is checked entry by entry and stays absent when the host did not answer', () => {
    const reference = { kind: 'pull', number: 2, url: 'https://tea.example.com/mona/tea/pulls/2', createdAt: '2026-10-03T10:00:00Z' };
    const detail = schemas.data.getIssue.parse({ number: 1, references: [reference] });
    expect(detail.references).toEqual([reference]);
    expect(Object.hasOwn(schemas.data.getIssue.parse({ number: 1 }), 'references')).toBe(false);
    expect(Object.hasOwn(schemas.data.changeRequestContext.parse({ changeRequest: {} }), 'references')).toBe(false);
    expect(schemas.data.changeRequestContext.parse({ references: [reference] }).references).toEqual([reference]);
  });

  test('a malformed timeline reference is dropped without failing the item it rides on', () => {
    const reference = { kind: 'pull', number: 2, url: 'https://tea.example.com/mona/tea/pulls/2', createdAt: '2026-10-03T10:00:00Z' };
    const malformed = [
      { ...reference, kind: 'discussion' },
      { ...reference, number: '2' },
      { ...reference, url: 'not a url' },
      { kind: 'issue', number: 1, url: 'https://tea.example.com/mona/tea/issues/1' },
    ];
    for (const method of ['getIssue', 'changeRequestContext'] as const) {
      const mixed = schemas.data[method].parse({ number: 1, references: [...malformed, reference] });
      expect(mixed).toEqual({ number: 1, references: [reference] });
      const none = schemas.data[method].parse({ number: 1, references: malformed });
      expect(none).toEqual({ number: 1 });
      expect(Object.hasOwn(none, 'references')).toBe(false);
      expect(schemas.data[method].parse({ number: 1, references: 'not a list' })).toEqual({ number: 1 });
    }
  });

  test('the outbound proxy takes only a path on the instance and the allowed headers', () => {
    expect(schemas.outboundRequest.safeParse({ method: 'POST', path: '/api/v1/repos/mona/tea/pulls', headers: { 'content-type': 'application/json' }, body: '{}' }).success).toBe(true);
    expect(schemas.outboundRequest.safeParse({ method: 'GET', path: '//evil.example/x' }).success).toBe(false);
    expect(schemas.outboundRequest.safeParse({ method: 'GET', path: 'https://evil.example/x' }).success).toBe(false);
    expect(schemas.outboundRequest.safeParse({ method: 'GET', path: '/x', headers: { authorization: 'token x' } }).success).toBe(false);
    expect(schemas.outboundRequest.safeParse({ method: 'HEAD', path: '/x' }).success).toBe(false);
  });
});

describe('notifications provider contract', () => {
  const session = { instance: 'https://slack.com', handle: 'h-1', account: { id: 'U123', login: 'mona' } };
  const notification = { kind: 'ready', title: 'Done', body: 'The parser passes.', tag: 'ready-ses_1', at: 1, sessionId: 'ses_1', sessionName: 'Fix', directory: '/repo', url: 'https://openchamber.example/s/ses_1' };
  const call = <T,>(patch?: T) => JSON.stringify({
    v: 1, requestId: 'req-1', method: 'notify', provider: 'ext-slack-bridge', session, input: { notification }, ...patch,
  });

  test('reads the body the host posts and refuses anything else', () => {
    expect(readNotificationsProviderRequest(call())).toEqual({
      v: 1, requestId: 'req-1', method: 'notify', provider: 'ext-slack-bridge', session, input: { notification },
    });
    expect(readNotificationsProviderRequest(call({ method: 'auth.verify', session: { ...session, account: null }, input: {} }))?.session.account).toBeNull();
    expect(readNotificationsProviderRequest(call({ session: { ...session, account: { id: 'U1', login: null } } }))?.session.account).toEqual({ id: 'U1', login: null });

    expect(readNotificationsProviderRequest('not json')).toBeNull();
    expect(readNotificationsProviderRequest(call({ v: 2 }))).toBeNull();
    expect(readNotificationsProviderRequest(call({ method: 'listChannels' }))).toBeNull();
    expect(readNotificationsProviderRequest(call({ provider: '' }))).toBeNull();
    expect(readNotificationsProviderRequest(call({ session: null }))).toBeNull();
    expect(readNotificationsProviderRequest(call({ session: { ...session, handle: '' } }))).toBeNull();
    expect(readNotificationsProviderRequest(call({ session: { ...session, account: { id: 7, login: 'mona' } } }))).toBeNull();
    expect(readNotificationsProviderRequest(call({ input: [] }))).toBeNull();
  });

  test('the three methods and their deadlines', () => {
    expect(NOTIFICATIONS_PROVIDER_METHODS).toEqual(['auth.verify', 'auth.probe', 'notify']);
    expect(isNotificationsProviderMethod('notify')).toBe(true);
    expect(isNotificationsProviderMethod('browser.open')).toBe(false);
    expect(notificationsProviderTimeoutMs('notify')).toBe(10_000);
    expect(notificationsProviderTimeoutMs('auth.verify')).toBe(15_000);
    expect(GUEST_NOTIFICATION_KINDS).toEqual(['ready', 'error', 'question', 'permission', 'review', 'goal_complete', 'goal_blocked', 'goal_budget', 'pull-request']);
  });

  test('the outbound helper posts to its own callback route with the handle', async () => {
    const seen: Array<{ url: string; authorization: string | null }> = [];
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      async fetch(request) {
        seen.push({ url: new URL(request.url).pathname, authorization: request.headers.get('authorization') });
        if (request.headers.get('authorization') === 'Bearer expired') {
          return Response.json({ error: { message: 'This call has ended', code: 'HANDLE_EXPIRED' } }, { status: 403 });
        }
        return Response.json({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"ok":true}' });
      },
    });
    try {
      expect(() => createNotificationsOutbound({ env: {} })).toThrow(OPENCHAMBER_HOST_CALLBACK_URL);
      const outbound = createNotificationsOutbound({ env: { [OPENCHAMBER_HOST_CALLBACK_URL]: `http://127.0.0.1:${server.port}` } });
      const answer = await outbound.request('h-1', { method: 'POST', path: '/api/chat.postMessage', headers: { 'content-type': 'application/json' }, body: '{}' });
      expect(answer).toEqual({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"ok":true}' });
      expect(seen[0]).toEqual({ url: NOTIFICATIONS_OUTBOUND_PATH, authorization: 'Bearer h-1' });
      const refused = await outbound.request('expired', { method: 'GET', path: '/x' }).catch((error: Error) => error);
      expect(refused).toBeInstanceOf(NotificationsOutboundError);
      expect(refused).toMatchObject({ code: 'HANDLE_EXPIRED', status: 403 });
    } finally {
      server.stop(true);
    }
  });

  test('the host checks the account, the probe and the delivery answer', () => {
    const schemas = notificationsProviderSchemasV1;
    expect(schemas.data['auth.verify'].safeParse({ account: { id: 'U123', login: 'mona', name: 'Mona' } }).success).toBe(true);
    expect(schemas.data['auth.verify'].safeParse({ account: { id: '', login: 'mona' } }).success).toBe(false);
    expect(schemas.data['auth.verify'].safeParse({ user: { id: 7, login: 'mona' } }).success).toBe(false);
    expect(schemas.data['auth.probe'].safeParse({ supported: true }).success).toBe(true);
    expect(schemas.data.notify.safeParse({ delivered: true }).success).toBe(true);
    expect(schemas.data.notify.safeParse({ delivered: false }).success).toBe(false);
    expect(schemas.data.notify.safeParse({ delivered: true, echo: notification }).success).toBe(false);
    expect(schemas.envelope.safeParse({ ok: false, error: { message: 'channel_not_found', status: 404, code: 'NOT_FOUND' } }).success).toBe(true);
    expect(schemas.outboundRequest.safeParse({ method: 'GET', path: 'https://evil.example/x' }).success).toBe(false);
  });

  test('an item may carry a short list of provider fields, bounded', () => {
    const schemas = trackerProviderSchemasV1;
    const summary = {
      id: 'i-1', identifier: 'PROJ-42', title: 'Broken login', url: 'https://youtrack.example.com/issue/PROJ-42',
      state: { id: 's-1', name: 'Open', category: 'todo' },
      fields: [{ id: 'f-1', label: 'Story points', value: '5' }, { id: 'f-2', label: 'Sprint', value: 'Sprint 12' }],
    };
    expect(schemas.data['items.list'].safeParse({ items: [summary], cursor: null, hasMore: false }).success).toBe(true);
    expect(schemas.data['items.get'].safeParse({ item: summary }).success).toBe(true);
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, fields: [] }], cursor: null, hasMore: false }).success).toBe(true);
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, fields: [{ id: 'f-1', label: 'Points', value: '5', color: '#fff' }] }], cursor: null, hasMore: false }).success).toBe(false);
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, fields: [{ id: '', label: 'Points', value: '5' }] }], cursor: null, hasMore: false }).success).toBe(false);
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, fields: [{ id: '   ', label: 'Points', value: '5' }] }], cursor: null, hasMore: false }).success).toBe(false);
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, fields: [{ id: 'a', label: 'Points', value: '5' }, { id: ' a ', label: 'Sprint', value: '12' }] }], cursor: null, hasMore: false }).success).toBe(false);
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, fields: [{ id: 'f-1', label: '', value: '5' }] }], cursor: null, hasMore: false }).success).toBe(false);
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, fields: [{ id: 'f-1', label: '   ', value: '5' }] }], cursor: null, hasMore: false }).success).toBe(false);
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, fields: [{ id: 'f-1', label: 'Points', value: '' }] }], cursor: null, hasMore: false }).success).toBe(false);
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, fields: [{ id: 'f-1', label: 'x'.repeat(129), value: '5' }] }], cursor: null, hasMore: false }).success).toBe(false);
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, fields: [{ id: 'f-1', label: 'Points', value: 'x'.repeat(1_025) }] }], cursor: null, hasMore: false }).success).toBe(false);
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, fields: Array.from({ length: 21 }, (_, index) => ({ id: `f-${index}`, label: 'Field', value: 'v' })) }], cursor: null, hasMore: false }).success).toBe(false);
  });
});

describe('tracker provider contract', () => {
  const session = { instance: 'https://youtrack.example.com', handle: 'h-1', account: { id: 'u-1', login: 'mona' } };
  const call = <T,>(patch?: T) => JSON.stringify({
    v: 1, requestId: 'req-1', method: 'items.get', provider: 'ext-youtrack', session, input: { id: 'i-1' }, ...patch,
  });

  test('reads the body the host posts and refuses anything else', () => {
    expect(readTrackerProviderRequest(call())).toEqual({
      v: 1, requestId: 'req-1', method: 'items.get', provider: 'ext-youtrack', session, input: { id: 'i-1' },
    });
    expect(readTrackerProviderRequest(call({ method: 'auth.probe', session: { ...session, account: null }, input: {} }))?.session.account).toBeNull();
    expect(readTrackerProviderRequest(call({ session: { ...session, account: { id: 'u-1', login: null } } }))?.session.account).toEqual({ id: 'u-1', login: null });

    expect(readTrackerProviderRequest('not json')).toBeNull();
    expect(readTrackerProviderRequest(call({ v: 2 }))).toBeNull();
    expect(readTrackerProviderRequest(call({ method: 'notify' }))).toBeNull();
    expect(readTrackerProviderRequest(call({ provider: '' }))).toBeNull();
    expect(readTrackerProviderRequest(call({ session: null }))).toBeNull();
    expect(readTrackerProviderRequest(call({ session: { ...session, handle: '' } }))).toBeNull();
    expect(readTrackerProviderRequest(call({ session: { ...session, account: { id: 7, login: 'mona' } } }))).toBeNull();
    expect(readTrackerProviderRequest(call({ input: [] }))).toBeNull();
  });

  test('only auth.status may come with no instance', () => {
    const status = { method: 'auth.status', session: { ...session, instance: null, account: null }, input: {} };
    expect(readTrackerProviderRequest(call(status))?.session).toEqual({ instance: null, handle: 'h-1', account: null });
    expect(readTrackerProviderRequest(call({ ...status, session: { ...status.session, instance: 'https://youtrack.example.com' } }))?.session.instance).toBe('https://youtrack.example.com');
    expect(readTrackerProviderRequest(call({ ...status, session: { ...status.session, instance: '' } }))).toBeNull();
    expect(readTrackerProviderRequest(call({ session: { ...session, instance: null } }))).toBeNull();
  });

  test('the eleven methods, the two writes and their deadlines', () => {
    expect(TRACKER_PROVIDER_METHODS).toEqual([
      'auth.probe', 'auth.verify', 'auth.status', 'items.list', 'items.get', 'items.updateState', 'items.liveSummaries', 'states.list', 'containers.list', 'filters.list', 'comments.create',
    ]);
    expect(trackerProviderTimeoutMs('auth.status')).toBe(15_000);
    expect(TRACKER_PROVIDER_WRITE_METHODS).toEqual(['items.updateState', 'comments.create']);
    expect(isTrackerProviderMethod('items.list')).toBe(true);
    expect(isTrackerProviderMethod('listIssues')).toBe(false);
    expect(isTrackerProviderWriteMethod('comments.create')).toBe(true);
    expect(isTrackerProviderWriteMethod('items.get')).toBe(false);
    expect(trackerProviderTimeoutMs('auth.verify')).toBe(15_000);
    expect(trackerProviderTimeoutMs('items.list')).toBe(20_000);
    expect(trackerProviderTimeoutMs('items.updateState')).toBe(30_000);
  });

  test('the outbound helper posts to its own callback route with the handle', async () => {
    const seen: Array<{ url: string; authorization: string | null }> = [];
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      async fetch(request) {
        seen.push({ url: new URL(request.url).pathname, authorization: request.headers.get('authorization') });
        if (request.headers.get('authorization') === 'Bearer read-only') {
          return Response.json({ error: { message: 'This call may not send POST to the tracker', code: 'METHOD_NOT_ALLOWED' } }, { status: 403 });
        }
        return Response.json({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"issues":[]}' });
      },
    });
    try {
      expect(() => createTrackerOutbound({ env: {} })).toThrow(OPENCHAMBER_HOST_CALLBACK_URL);
      const outbound = createTrackerOutbound({ env: { [OPENCHAMBER_HOST_CALLBACK_URL]: `http://127.0.0.1:${server.port}` } });
      const answer = await outbound.request('h-1', { method: 'GET', path: '/api/issues', query: { query: 'PROJ-1' } });
      expect(answer).toEqual({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"issues":[]}' });
      expect(seen[0]).toEqual({ url: TRACKER_OUTBOUND_PATH, authorization: 'Bearer h-1' });
      const refused = await outbound.request('read-only', { method: 'POST', path: '/api/issues/1/comments', body: '{}' }).catch((error: Error) => error);
      expect(refused).toBeInstanceOf(TrackerOutboundError);
      expect(refused).toMatchObject({ code: 'METHOD_NOT_ALLOWED', status: 403 });
    } finally {
      server.stop(true);
    }
  });

  test('the host checks every answer in the neutral shapes, bounded', () => {
    const schemas = trackerProviderSchemasV1;
    const summary = {
      id: 'i-1', identifier: 'PROJ-42', title: 'Broken login', url: 'https://youtrack.example.com/issue/PROJ-42',
      state: { id: 's-1', name: 'Open', category: 'todo' }, priority: 'high',
      labels: [{ id: 'l-1', name: 'bug', color: '#ff0000' }], assignee: { name: 'Mona', avatarUrl: null },
      container: { id: 'p-1', key: 'PROJ', name: 'Project' }, parent: null, progress: { total: 3, done: 1, more: false }, updatedAt: '2026-10-31T00:00:00Z',
    };
    expect(schemas.data['auth.verify'].safeParse({ account: { id: 'u-1', login: 'mona', name: 'Mona' } }).success).toBe(true);
    expect(schemas.data['auth.verify'].safeParse({ account: { id: 'u-1', login: null } }).success).toBe(true);
    expect(schemas.data['auth.status'].safeParse({ account: { id: 'u-1', login: 'mona' }, instance: 'https://youtrack.example.com' }).success).toBe(true);
    expect(schemas.data['auth.status'].safeParse({ account: null }).success).toBe(true);
    expect(schemas.data['auth.status'].safeParse({}).success).toBe(false);
    expect(schemas.data['auth.status'].safeParse({ account: null, instance: '' }).success).toBe(false);
    expect(schemas.data['auth.verify'].safeParse({ account: { id: '', login: 'mona' } }).success).toBe(false);
    expect(schemas.data['auth.probe'].safeParse({ supported: false, message: 'Not a YouTrack server' }).success).toBe(true);
    expect(schemas.data['items.list'].safeParse({ items: [summary], cursor: null, hasMore: false }).success).toBe(true);
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, provider: 'ext-youtrack' }], cursor: null, hasMore: false }).success).toBe(false);
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, url: 'javascript:alert(1)' }], cursor: null, hasMore: false }).success).toBe(false);
    expect(schemas.data['items.get'].safeParse({ item: { ...summary, url: '/issue/PROJ-42' } }).success).toBe(false);
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, parent: summary }], cursor: null, hasMore: false }).success).toBe(true);
    // A parent of a parent is not carried: related items are one level deep.
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, parent: { ...summary, parent: summary } }], cursor: null, hasMore: false }).success).toBe(false);
    expect(schemas.data['items.list'].safeParse({ items: Array.from({ length: 101 }, () => summary), cursor: null, hasMore: true }).success).toBe(false);
    expect(schemas.data['items.get'].safeParse({ item: null }).success).toBe(true);
    expect(schemas.data['items.get'].safeParse({ item: { ...summary, description: 'Steps', comments: [{ id: 'c-1', body: 'Hi', createdAt: null, author: null }], children: [summary], childrenMore: false } }).success).toBe(true);
    expect(schemas.data['items.updateState'].safeParse({ item: summary }).success).toBe(true);
    expect(schemas.data['states.list'].safeParse({ states: [{ id: 's-1', name: 'Open', category: 'todo', position: 0 }] }).success).toBe(true);
    expect(schemas.data['states.list'].safeParse({ states: [{ id: 's-1', name: 'Open', category: 'later', position: 0 }] }).success).toBe(false);
    expect(schemas.data['items.liveSummaries'].safeParse({ items: [{ identifier: 'PROJ-42', title: 'Broken login', state: { name: 'Done', category: 'done' } }] }).success).toBe(true);
    expect(schemas.data['items.liveSummaries'].safeParse({ items: [{ identifier: 'PROJ-42', title: 'Broken login', state: { name: 'Done', category: null } }] }).success).toBe(false);
    expect(schemas.data['containers.list'].safeParse({ containers: [{ id: 'p-1', key: 'PROJ', name: 'Project' }] }).success).toBe(true);
    expect(schemas.data['containers.list'].safeParse({ containers: [
      { id: 'p-1', key: 'PROJ', name: 'Project', kind: 'project' },
      { id: 'b-1', key: null, name: 'Board', kind: 'board', parent: { id: 'p-1', key: 'PROJ', name: 'Project' } },
      { id: 's-1', key: null, name: 'Sprint 1', kind: 'sprint', parent: { id: 'b-1', key: null, name: 'Board' } },
    ] }).success).toBe(true);
    expect(schemas.data['containers.list'].safeParse({ containers: [{ id: 'e-1', key: null, name: 'Epic', kind: 'epic' }] }).success).toBe(false);
    expect(schemas.data['containers.list'].safeParse({ containers: [{ id: 'b-1', key: null, name: 'Board', kind: 'board', parent: { id: 'p-1', key: 'PROJ', name: 'Project', kind: 'project' } }] }).success).toBe(false);
    expect(schemas.data['items.list'].safeParse({ items: [{ ...summary, container: { id: 'p-1', key: 'PROJ', name: 'Project', kind: 'project' } }], cursor: null, hasMore: false }).success).toBe(true);
    expect(schemas.data['filters.list'].safeParse({ filters: [{ id: 'f-1', name: 'My queue' }] }).success).toBe(true);
    expect(schemas.data['filters.list'].safeParse({ filters: [] }).success).toBe(true);
    expect(schemas.data['filters.list'].safeParse({ filters: [{ id: 'f-1' }] }).success).toBe(false);
    expect(schemas.data['filters.list'].safeParse({ filters: [{ id: 'f-1', name: 'My queue', jql: 'project = X' }] }).success).toBe(false);
    expect(schemas.data['filters.list'].safeParse({ filters: Array.from({ length: 101 }, (_, index) => ({ id: `f-${index}`, name: `Filter ${index}` })) }).success).toBe(false);
    expect(schemas.data['comments.create'].safeParse({ comment: { id: 'c-9' } }).success).toBe(true);
    expect(schemas.data['comments.create'].safeParse({ comment: null }).success).toBe(true);
    expect(schemas.data['comments.create'].safeParse({ comment: { id: 'c-9', body: 'echo' } }).success).toBe(false);
    expect(schemas.envelope.safeParse({ ok: false, error: { message: 'Not found', status: 404, code: 'NOT_FOUND' } }).success).toBe(true);
    expect(schemas.outboundRequest.safeParse({ method: 'GET', path: 'https://evil.example/x' }).success).toBe(false);
  });

  test('an answer may say how the account is doing, bounded and only beside data', () => {
    const schemas = trackerProviderSchemasV1;
    expect(schemas.envelope.safeParse({ ok: true, data: {}, health: { state: 'ok' } }).success).toBe(true);
    expect(schemas.envelope.safeParse({ ok: true, data: {}, health: { state: 'needs-attention', reason: 'The token was revoked' } }).success).toBe(true);
    expect(schemas.envelope.safeParse({ ok: true, data: {}, health: { state: 'needs-attention', reason: 'x'.repeat(256) } }).success).toBe(true);
    expect(schemas.envelope.safeParse({ ok: true, data: {} }).success).toBe(true);
    expect(schemas.envelope.safeParse({ ok: true, data: {}, health: { state: 'needs-attention' } }).success).toBe(false);
    expect(schemas.envelope.safeParse({ ok: true, data: {}, health: { state: 'needs-attention', reason: '' } }).success).toBe(false);
    expect(schemas.envelope.safeParse({ ok: true, data: {}, health: { state: 'needs-attention', reason: '   ' } }).success).toBe(false);
    expect(schemas.envelope.safeParse({ ok: true, data: {}, health: { state: 'needs-attention', reason: 'x'.repeat(257) } }).success).toBe(false);
    expect(schemas.envelope.safeParse({ ok: true, data: {}, health: { state: 'expiring' } }).success).toBe(false);
    expect(schemas.envelope.safeParse({ ok: true, data: {}, health: { state: 'ok', reason: 'fine' } }).success).toBe(false);
    expect(schemas.envelope.safeParse({ ok: false, error: { message: 'Not found' }, health: { state: 'ok' } }).success).toBe(false);
  });
});

describe('quota provider contract', () => {
  const credentials = { openrouter: { type: 'api', key: 'sk-or-1' }, deepinfra: { type: 'oauth', access: 'a', refresh: 'r', expires: 1_800_000_000_000 } };
  const call = <T,>(patch?: T) => JSON.stringify({ v: 1, requestId: 'req-1', method: 'usage.read', provider: 'ext-teapot-usage', input: { credentials }, ...patch });

  test('reads the body the host posts and refuses anything else', () => {
    expect(readQuotaProviderRequest(call())).toEqual({ v: 1, requestId: 'req-1', method: 'usage.read', provider: 'ext-teapot-usage', input: { credentials } });
    expect(readQuotaProviderRequest(call({ input: { credentials: {} } }))?.input.credentials).toEqual({});

    expect(readQuotaProviderRequest('not json')).toBeNull();
    expect(readQuotaProviderRequest(call({ v: 2 }))).toBeNull();
    expect(readQuotaProviderRequest(call({ method: 'items.list' }))).toBeNull();
    expect(readQuotaProviderRequest(call({ provider: '' }))).toBeNull();
    expect(readQuotaProviderRequest(call({ input: [] }))).toBeNull();
    expect(readQuotaProviderRequest(call({ input: {} }))).toBeNull();
    expect(readQuotaProviderRequest(call({ input: { credentials: [] } }))).toBeNull();
    expect(readQuotaProviderRequest(call({ input: { credentials: { openrouter: 'sk-or-1' } } }))).toBeNull();
    expect(QUOTA_PROVIDER_METHODS).toEqual(['usage.read']);
    expect(isQuotaProviderMethod('usage.read')).toBe(true);
    expect(isQuotaProviderMethod('items.list')).toBe(false);
  });

  test('the host accepts a result shaped like a built-in\'s and refuses one it cannot draw', () => {
    const usage = quotaProviderSchemasV1.data['usage.read'];
    const window = { usedPercent: 42, windowSeconds: 18_000, resetAt: 1_800_000_000_000 };
    const result = { ok: true, configured: true, planLabel: 'Pro', usage: { windows: { '5h': window, credits_balance: { usedPercent: null, valueLabel: '$12.50', value: { kind: 'spend', spent: 7.5, limit: 20 } } }, models: { 'teapot-large': { windows: { weekly: { usedPercent: 10, creditsUsed: 3 } } } } } };
    expect(usage.safeParse(result).success).toBe(true);
    expect(usage.safeParse({ ok: false, configured: true, error: 'The key was refused; make a new one at teapot.example.', usage: null }).success).toBe(true);
    expect(usage.safeParse({ ok: false, configured: false, error: 'Not configured', usage: null }).success).toBe(true);

    expect(usage.safeParse({ ...result, extra: 1 }).success).toBe(false);
    expect(usage.safeParse({ ...result, usage: { windows: { '5h': { ...window, extra: 1 } } } }).success).toBe(false);
    // A `__proto__` key from a service's JSON never reaches the UI's iteration: zod leaves it out of the record it builds.
    const prototypeKey = usage.safeParse({ ...result, usage: { windows: JSON.parse('{"__proto__":{"usedPercent":1},"5h":{"usedPercent":2}}') } });
    expect(prototypeKey.success && Object.keys(prototypeKey.data.usage!.windows)).toEqual(['5h']);
    expect(usage.safeParse({ ...result, usage: { windows: JSON.parse('{"constructor":{"usedPercent":1}}') } }).success).toBe(false);
    expect(usage.safeParse({ ...result, usage: { windows: Object.fromEntries(Array.from({ length: 33 }, (_, index) => [`w${index}`, window])) } }).success).toBe(false);
    expect(usage.safeParse({ ...result, usage: { windows: { '5h': { usedPercent: -1 } } } }).success).toBe(false);
    expect(usage.safeParse({ ...result, usage: { windows: { '5h': { usedPercent: 1, resetAt: 1.5 } } } }).success).toBe(false);
    expect(usage.safeParse({ ...result, usage: { windows: { '5h': { usedPercent: 1, valueLabel: 'x'.repeat(129) } } } }).success).toBe(false);
    expect(usage.safeParse({ ...result, usage: { windows: { '5h': { usedPercent: 1, value: { kind: 'spend', spent: 1, limit: 0 } } } } }).success).toBe(false);
    expect(usage.safeParse({ ...result, usage: { windows: { '5h': { usedPercent: 1, value: { kind: 'spend', spent: null, limit: null } } } } }).success).toBe(false);
    expect(usage.safeParse({ ...result, planLabel: 'x'.repeat(129) }).success).toBe(false);
    expect(usage.safeParse({ ok: true, configured: true, usage: { windows: {}, models: Object.fromEntries(Array.from({ length: 65 }, (_, index) => [`m${index}`, { windows: {} }])) } }).success).toBe(false);
    expect(quotaProviderSchemasV1.envelope.safeParse({ ok: false, error: { message: 'down', status: 503 } }).success).toBe(true);
  });
});
