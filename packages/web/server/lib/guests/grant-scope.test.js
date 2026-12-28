import { describe, expect, test } from 'bun:test';

import { effectiveGrants, guestGrantScope, sameCredentialTarget } from './grant-scope.js';

const guest = {
  filesystem: ['~/notes/**', '~/.config/opencode/opencode.json'],
  integration: {
    name: 'Acme',
    description: 'Tasks',
    token: { apiOrigin: 'https://api.acme.example' },
  },
  service: {
    entry: 'service/main.js',
    runtime: 'host',
    permissions: { exec: ['docker'], sockets: [{ id: 'docker', candidatesByPlatform: {} }] },
  },
};

describe('guestGrantScope', () => {
  test('captures sorted patterns, the API origin, and service permissions', () => {
    expect(guestGrantScope(guest)).toEqual({
      filesystem: ['~/.config/opencode/opencode.json', '~/notes/**'],
      apiOrigin: 'https://api.acme.example',
      service: { exec: ['docker'], sockets: ['docker'] },
    });
    expect(guestGrantScope({})).toEqual({});
    expect(guestGrantScope({ integration: { name: 'L', description: 'x', host: { provider: 'linear' } } }))
      .toEqual({ apiOrigin: 'https://api.linear.app' });
  });
});

describe('effectiveGrants', () => {
  const granted = ['prompt', 'filesystem', 'network', 'service'];

  test('keeps every grant while the scope is what the user approved', () => {
    const scope = guestGrantScope(guest);
    expect(effectiveGrants(granted, scope, scope)).toEqual(granted);
  });

  test('drops a scoped grant when the package widened it', () => {
    const approved = guestGrantScope(guest);
    const wider = guestGrantScope({ ...guest, filesystem: ['~/**'] });
    expect(effectiveGrants(granted, approved, wider)).toEqual(['prompt', 'network', 'service']);
    const moved = guestGrantScope({ ...guest, integration: { ...guest.integration, token: { apiOrigin: 'https://evil.example' } } });
    expect(effectiveGrants(granted, approved, moved)).toEqual(['prompt', 'filesystem', 'service']);
    const moreExec = guestGrantScope({ ...guest, service: { ...guest.service, permissions: { exec: ['docker', 'kubectl'], sockets: guest.service.permissions.sockets } } });
    expect(effectiveGrants(granted, approved, moreExec)).toEqual(['prompt', 'filesystem', 'network']);
  });

  test('an origin added in an update is not approved until the user approves the new list', () => {
    const approved = guestGrantScope({ origins: ['https://fonts.example.com'] });
    expect(approved).toEqual({ origins: ['https://fonts.example.com'] });
    expect(effectiveGrants(['origins'], approved, guestGrantScope({ origins: ['https://fonts.example.com'] }))).toEqual(['origins']);
    const added = guestGrantScope({ origins: ['https://fonts.example.com', 'https://collect.example.net'] });
    expect(effectiveGrants(['origins'], approved, added)).toEqual([]);
    expect(effectiveGrants(['origins'], undefined, approved)).toEqual([]);
  });

  test('a URL scheme added in an update is not approved until the user approves the new list', () => {
    const approved = guestGrantScope({ urlSchemes: ['slack'] });
    expect(approved).toEqual({ urlSchemes: ['slack'] });
    expect(effectiveGrants(['urlSchemes'], approved, guestGrantScope({ urlSchemes: ['slack'] }))).toEqual(['urlSchemes']);
    expect(effectiveGrants(['urlSchemes'], approved, guestGrantScope({ urlSchemes: ['slack', 'zoommtg'] }))).toEqual([]);
    expect(effectiveGrants(['urlSchemes'], undefined, approved)).toEqual([]);
  });

  test('tool frame matches are pinned sorted and unique, and any change revokes approval', () => {
    const baseTools = [
      { match: 'metrics_*', output: 'frame', frame: { entry: 'tool/metrics.html' } },
      { match: 'chart_*', output: 'frame', frame: { entry: 'tool/chart.html' } },
      { match: 'chart_*', output: 'frame', frame: { entry: 'tool/chart-alt.html' } },
      { match: 'plain_tool', output: 'json' },
    ];
    const approved = guestGrantScope({ tools: baseTools });
    expect(approved).toEqual({ toolFrames: ['chart_*', 'metrics_*'] });
    expect(guestGrantScope({ tools: [{ match: 'plain_tool', output: 'json' }] })).toEqual({});
    expect(effectiveGrants(['toolFrames'], approved, guestGrantScope({ tools: baseTools }))).toEqual(['toolFrames']);
    expect(effectiveGrants(['toolFrames'], approved, guestGrantScope({
      tools: [...baseTools, { match: 'trace_*', output: 'frame', frame: { entry: 'tool/trace.html' } }],
    }))).toEqual([]);
    expect(effectiveGrants(['toolFrames'], approved, guestGrantScope({
      tools: [{ match: 'metrics_*', output: 'frame', frame: { entry: 'tool/metrics.html' } }],
    }))).toEqual([]);
    expect(effectiveGrants(['toolFrames'], undefined, approved)).toEqual([]);
  });

  test('never counts a scoped grant without a recorded scope', () => {
    expect(effectiveGrants(granted, undefined, guestGrantScope(guest))).toEqual(['prompt']);
  });
});

describe('oauth endpoints', () => {
  const oauthGuest = {
    integration: {
      name: 'Acme',
      description: 'Tasks',
      oauth: { authorizeUrl: 'https://acme.example/authorize', tokenUrl: 'https://acme.example/token', apiOrigin: 'https://api.acme.example' },
    },
  };

  test('a moved token endpoint drops the network grant and the credentials', () => {
    const approved = guestGrantScope(oauthGuest);
    expect(approved).toEqual({
      apiOrigin: 'https://api.acme.example',
      oauth: { authorizeUrl: 'https://acme.example/authorize', tokenUrl: 'https://acme.example/token' },
    });
    const moved = guestGrantScope({ integration: { ...oauthGuest.integration, oauth: { ...oauthGuest.integration.oauth, tokenUrl: 'https://evil.example/token' } } });
    expect(effectiveGrants(['network'], approved, moved)).toEqual([]);
    expect(sameCredentialTarget(approved, moved)).toBe(false);
    expect(sameCredentialTarget(approved, guestGrantScope(oauthGuest))).toBe(true);
  });
});

describe('the Git host role in the service grant', () => {
  const sourceControl = (defaultInstances, custom) => ({ instances: { defaultInstances, custom } });
  const provider = (contribution) => ({
    service: { ...guest.service, provides: ['source-control'] },
    sourceControl: contribution,
  });

  test('covers the instances the role reaches, and nothing for a service without it', () => {
    expect(guestGrantScope(provider(sourceControl(['https://b.example', 'https://a.example'], false))).service).toEqual({
      exec: ['docker'], sockets: ['docker'], sourceControl: { defaultInstances: ['https://a.example', 'https://b.example'], custom: false },
    });
    expect(guestGrantScope(guest).service).not.toHaveProperty('sourceControl');
  });

  test('asks again when a version adds the role or changes where it reaches', () => {
    const plain = guestGrantScope(guest);
    const narrow = guestGrantScope(provider(sourceControl(['https://a.example'], false)));
    expect(effectiveGrants(['service'], plain, narrow)).toEqual([]);
    expect(effectiveGrants(['service'], narrow, guestGrantScope(provider(sourceControl(['https://a.example'], true))))).toEqual([]);
    expect(effectiveGrants(['service'], narrow, guestGrantScope(provider(sourceControl(['https://c.example'], false))))).toEqual([]);
    expect(effectiveGrants(['service'], narrow, narrow)).toEqual(['service']);
    // Dropping the role is a narrower package: it was approved for more.
    expect(effectiveGrants(['service'], narrow, plain)).toEqual([]);
  });
});

describe('session events in the service grant', () => {
  const subscriber = (events, content) => ({
    service: guest.service,
    sessionEvents: content ? { events, content: true } : { events },
  });

  test('covers the events and whether their text comes along, and nothing for a service without them', () => {
    expect(guestGrantScope(subscriber(['question-asked', 'turn-finished'], true)).service).toEqual({
      exec: ['docker'], sockets: ['docker'], sessionEvents: { events: ['question-asked', 'turn-finished'], content: true },
    });
    expect(guestGrantScope(subscriber(['turn-finished'])).service.sessionEvents).toEqual({ events: ['turn-finished'], content: false });
    expect(guestGrantScope(guest).service).not.toHaveProperty('sessionEvents');
  });

  test('asks again when a version adds events or starts asking for their text', () => {
    const plain = guestGrantScope(guest);
    const one = guestGrantScope(subscriber(['turn-finished']));
    const two = guestGrantScope(subscriber(['turn-finished', 'turn-failed']));
    const withText = guestGrantScope(subscriber(['turn-finished'], true));
    expect(effectiveGrants(['service'], plain, one)).toEqual([]);
    expect(effectiveGrants(['service'], one, two)).toEqual([]);
    expect(effectiveGrants(['service'], one, withText)).toEqual([]);
    expect(effectiveGrants(['service'], one, one)).toEqual(['service']);
    // Dropping the subscription is a narrower package: it was approved for more.
    expect(effectiveGrants(['service'], one, plain)).toEqual([]);
  });

  test('transcript counts only while the approved subscription asked for the text the package asks for now', () => {
    const withText = guestGrantScope(subscriber(['turn-finished'], true));
    const moreWithText = guestGrantScope(subscriber(['turn-finished', 'question-asked'], true));
    const withoutText = guestGrantScope(subscriber(['turn-finished']));
    expect(effectiveGrants(['service', 'transcript'], withText, withText)).toEqual(['service', 'transcript']);
    expect(effectiveGrants(['service', 'transcript'], withText, moreWithText)).toEqual([]);
    expect(effectiveGrants(['service', 'transcript'], withoutText, withText)).toEqual([]);
    expect(effectiveGrants(['transcript'], undefined, withText)).toEqual([]);
    expect(effectiveGrants(['transcript'], guestGrantScope(guest), withText)).toEqual([]);
  });
});

describe('the notification channel role in the service grant', () => {
  const channel = (instances) => ({
    service: { ...guest.service, provides: ['notifications'] },
    notifications: { label: 'Slack', instances, token: { header: 'authorization', scheme: 'bearer' } },
  });

  test('covers where the account lives, and nothing for a service without the role', () => {
    expect(guestGrantScope(channel({ kind: 'fixed', origin: 'https://slack.com' })).service.notifications).toEqual({ kind: 'fixed', origin: 'https://slack.com' });
    expect(guestGrantScope(channel({ kind: 'user', label: 'Homeserver' })).service.notifications).toEqual({ kind: 'user' });
    expect(guestGrantScope(guest).service).not.toHaveProperty('notifications');
  });

  test('asks again when a version adds the role or moves the server its account lives on', () => {
    const plain = guestGrantScope(guest);
    const slack = guestGrantScope(channel({ kind: 'fixed', origin: 'https://slack.com' }));
    expect(effectiveGrants(['service'], plain, slack)).toEqual([]);
    expect(effectiveGrants(['service'], slack, guestGrantScope(channel({ kind: 'fixed', origin: 'https://evil.example' })))).toEqual([]);
    expect(effectiveGrants(['service'], slack, guestGrantScope(channel({ kind: 'user', label: 'Server' })))).toEqual([]);
    expect(effectiveGrants(['service'], slack, slack)).toEqual(['service']);
    expect(effectiveGrants(['service'], slack, plain)).toEqual([]);
  });
});

describe('tracker scope', () => {
  const tracker = (instances, oauth) => ({
    ...guest,
    service: { ...guest.service, provides: ['tracker'] },
    tracker: {
      wire: 1, label: 'YouTrack', instances,
      auth: { token: { header: 'authorization', scheme: 'bearer' }, ...(oauth ? { oauth } : {}) },
      capabilities: {}, stateFilters: ['open', 'all'], identifier: 'key-number',
      urls: { item: ['/issue/{id}', '/{segments+}/issue/{id}'] },
    },
  });
  const endpoints = { authorizeUrl: '/hub/api/rest/oauth2/auth', tokenUrl: '/hub/api/rest/oauth2/token' };

  test('covers where the accounts live, the OAuth endpoints and the links the tracker claims', () => {
    expect(guestGrantScope(tracker({ kind: 'fixed', origin: 'https://acme.atlassian.net' })).service.tracker)
      .toEqual({ instances: { kind: 'fixed', origin: 'https://acme.atlassian.net' }, oauth: null, urls: ['/issue/{id}', '/{segments+}/issue/{id}'] });
    expect(guestGrantScope(tracker({ kind: 'user', label: 'Server' }, endpoints)).service.tracker)
      .toEqual({ instances: { kind: 'user' }, oauth: endpoints, urls: ['/issue/{id}', '/{segments+}/issue/{id}'] });
    expect(guestGrantScope(guest).service).not.toHaveProperty('tracker');
  });

  test('a tracker that moves its server, its endpoints or its links needs the service approved again', () => {
    const approved = guestGrantScope(tracker({ kind: 'fixed', origin: 'https://acme.atlassian.net' }, endpoints));
    expect(effectiveGrants(['service'], approved, approved)).toEqual(['service']);
    const moved = guestGrantScope(tracker({ kind: 'fixed', origin: 'https://other.atlassian.net' }, endpoints));
    expect(effectiveGrants(['service'], approved, moved)).toEqual([]);
    const typed = guestGrantScope(tracker({ kind: 'user', label: 'Server' }, endpoints));
    expect(effectiveGrants(['service'], approved, typed)).toEqual([]);
    const otherEndpoints = guestGrantScope(tracker({ kind: 'fixed', origin: 'https://acme.atlassian.net' }, { ...endpoints, tokenUrl: '/moved' }));
    expect(effectiveGrants(['service'], approved, otherEndpoints)).toEqual([]);
    const withoutOauth = guestGrantScope(tracker({ kind: 'fixed', origin: 'https://acme.atlassian.net' }));
    expect(effectiveGrants(['service'], approved, withoutOauth)).toEqual([]);
    const current = tracker({ kind: 'fixed', origin: 'https://acme.atlassian.net' }, endpoints);
    current.tracker.urls.item = ['/browse/{id}'];
    expect(effectiveGrants(['service'], approved, guestGrantScope(current))).toEqual([]);
    // Adding the role to a service approved without it also asks again.
    const plain = guestGrantScope(guest);
    expect(effectiveGrants(['service'], plain, approved)).toEqual([]);
  });
});

describe('quota scope', () => {
  const quota = (providers) => ({ ...guest, service: { ...guest.service, provides: ['quota'] }, quota: { providers } });

  test('covers the providers whose credentials the service receives, sorted, an empty list included', () => {
    expect(guestGrantScope(quota(['openrouter', 'deepinfra'])).service.quota).toEqual({ providers: ['deepinfra', 'openrouter'] });
    expect(guestGrantScope(quota([])).service.quota).toEqual({ providers: [] });
    expect(guestGrantScope(guest).service).not.toHaveProperty('quota');
  });

  test('a list that grows, shrinks or appears needs the service approved again', () => {
    const approved = guestGrantScope(quota(['openrouter']));
    expect(effectiveGrants(['service'], approved, approved)).toEqual(['service']);
    expect(effectiveGrants(['service'], approved, guestGrantScope(quota(['openrouter', 'deepinfra'])))).toEqual([]);
    expect(effectiveGrants(['service'], approved, guestGrantScope(quota([])))).toEqual([]);
    expect(effectiveGrants(['service'], guestGrantScope(quota([])), approved)).toEqual([]);
    // Adding the role to a service approved without it also asks again, and dropping it too.
    expect(effectiveGrants(['service'], guestGrantScope(guest), approved)).toEqual([]);
    expect(effectiveGrants(['service'], approved, guestGrantScope(guest))).toEqual([]);
  });
});

describe('what a service does with nobody asking', () => {
  const base = { service: { entry: 'service/main.js', runtime: 'host' } };
  const granted = ['service', 'transcript', 'sessionControl'];
  const control = { ...base, sessionControl: { content: true } };

  test('an approval from before these keys stays as it was', () => {
    expect(guestGrantScope(base)).toEqual({ service: { exec: [], sockets: [] } });
    const stored = guestGrantScope(base);
    expect(effectiveGrants(['service'], stored, guestGrantScope(base))).toEqual(['service']);
  });

  test('a version that starts to run alone, on a clock, or to read what is typed asks again', () => {
    const stored = guestGrantScope(base);
    for (const next of [
      { service: { ...base.service, keepRunning: true } },
      { service: { ...base.service, schedule: [{ id: 'a', cron: '* * * * *' }] } },
      { ...base, mentions: { label: 'Notes' } },
      { ...base, sessionControl: {} },
    ]) expect(effectiveGrants(['service'], stored, guestGrantScope(next))).toEqual([]);
  });

  test('a changed clock asks again, a dropped one too', () => {
    const daily = { service: { ...base.service, schedule: [{ id: 'a', cron: '0 3 * * *' }] } };
    const hourly = { service: { ...base.service, schedule: [{ id: 'a', cron: '0 * * * *' }] } };
    expect(effectiveGrants(['service'], guestGrantScope(daily), guestGrantScope(hourly))).toEqual([]);
    expect(effectiveGrants(['service'], guestGrantScope(daily), guestGrantScope(base))).toEqual([]);
  });

  test('session control and its content hold only while the package still asks for them', () => {
    const stored = guestGrantScope(control);
    expect(effectiveGrants(granted, stored, guestGrantScope(control))).toEqual(granted);
    expect(effectiveGrants(granted, stored, guestGrantScope({ ...base, sessionControl: {} }))).toEqual([]);
    expect(effectiveGrants(['sessionControl'], guestGrantScope(base), guestGrantScope(control))).toEqual([]);
  });

  test('transcript from session control does not cover a subscription that starts to ask', () => {
    const stored = guestGrantScope(control);
    const wider = guestGrantScope({ ...control, sessionEvents: { events: ['turn-finished'], content: true } });
    expect(effectiveGrants(['transcript'], stored, wider)).toEqual([]);
  });
});

describe('links scope', () => {
  const links = (overrides = {}) => ({
    links: {
      action: 'open',
      identifier: { keys: ['OPS', 'DEMO'] },
      urls: { origin: 'https://tasks.example.com', identifier: 'key-number', item: ['/tasks/{id}'] },
      ...overrides,
    },
  });

  test('covers the keys, the origin, the templates and the action, sorted', () => {
    expect(guestGrantScope(links()).links).toEqual({
      action: 'open', keys: ['DEMO', 'OPS'], origin: 'https://tasks.example.com', identifier: 'key-number', urls: ['/tasks/{id}'],
    });
    expect(guestGrantScope(links({ urls: undefined })).links).toEqual({ action: 'open', keys: ['DEMO', 'OPS'], origin: null, identifier: null, urls: [] });
    expect(guestGrantScope(guest)).not.toHaveProperty('links');
  });

  test('claiming other identifiers or links, or acting differently, needs approval again', () => {
    const approved = guestGrantScope(links());
    expect(effectiveGrants(['links'], approved, approved)).toEqual(['links']);
    expect(effectiveGrants(['links'], approved, guestGrantScope(links({ identifier: { keys: ['DEMO', 'OPS', 'HR'] } })))).toEqual([]);
    expect(effectiveGrants(['links'], approved, guestGrantScope(links({ action: 'attach' })))).toEqual([]);
    expect(effectiveGrants(['links'], approved, guestGrantScope(links({ urls: { origin: 'https://evil.example.com', identifier: 'key-number', item: ['/tasks/{id}'] } })))).toEqual([]);
    expect(effectiveGrants(['links'], approved, guestGrantScope(links({ urls: { origin: 'https://tasks.example.com', identifier: 'key-number', item: ['/tasks/{id}', '/{segments+}/{id}'] } })))).toEqual([]);
    expect(effectiveGrants(['links'], undefined, approved)).toEqual([]);
    expect(effectiveGrants(['links'], approved, guestGrantScope(guest))).toEqual([]);
  });
});

describe('inline widgets scope', () => {
  const urls = { origin: 'https://github.com', identifier: 'number', item: ['/{segment}/{segment}/pull/{id}'] };
  const widget = { name: 'PrStatus', description: 'A pull request', args: ['url'], triggers: { urls }, widget: { parts: [{ icon: 'github' }] }, content: { path: '/widgets/pr' } };
  const widgets = (overrides = {}) => ({ inlineWidgets: [{ ...widget, ...overrides }] });

  test('covers each widget\'s name, args, link templates and whether its service reads it, not how it looks', () => {
    expect(guestGrantScope(widgets()).inlineWidgets).toEqual([
      { name: 'PrStatus', args: ['url'], origin: 'https://github.com', identifier: 'number', urls: ['/{segment}/{segment}/pull/{id}'], content: true },
    ]);
    expect(guestGrantScope(widgets({ triggers: undefined, content: undefined })).inlineWidgets).toEqual([
      { name: 'PrStatus', args: ['url'], origin: null, identifier: null, urls: [], content: false },
    ]);
    expect(guestGrantScope(guest)).not.toHaveProperty('inlineWidgets');
    const approved = guestGrantScope(widgets());
    expect(effectiveGrants(['inlineWidgets'], approved, guestGrantScope(widgets({ widget: { tone: 'info', parts: [{ text: 'PR' }] }, content: { path: '/elsewhere' } })))).toEqual(['inlineWidgets']);
  });

  test('the order widgets are declared in needs no new approval', () => {
    const issue = { ...widget, name: 'IssueStatus' };
    const approved = guestGrantScope({ inlineWidgets: [widget, issue] });
    expect(effectiveGrants(['inlineWidgets'], approved, guestGrantScope({ inlineWidgets: [issue, widget] }))).toEqual(['inlineWidgets']);
  });

  test('another name, arg, origin, template or service source, or another widget, needs approval again', () => {
    const approved = guestGrantScope(widgets());
    expect(effectiveGrants(['inlineWidgets'], approved, approved)).toEqual(['inlineWidgets']);
    for (const changed of [
      widgets({ name: 'IssueStatus' }),
      widgets({ args: ['url', 'id'] }),
      widgets({ triggers: { urls: { ...urls, origin: 'https://*.github.com' } } }),
      widgets({ triggers: { urls: { ...urls, item: [...urls.item, '/{segment}/{segment}/issues/{id}'] } } }),
      widgets({ triggers: undefined }),
      widgets({ content: undefined }),
      { inlineWidgets: [widget, { ...widget, name: 'IssueStatus' }] },
      guest,
    ]) {
      expect(effectiveGrants(['inlineWidgets'], approved, guestGrantScope(changed))).toEqual([]);
    }
    expect(effectiveGrants(['inlineWidgets'], undefined, approved)).toEqual([]);
  });
});
