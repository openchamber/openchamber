import type { Json } from '../model.ts';

const richGeneral: Json = {
  name: '@acme/rich-general',
  version: '1.2.3-beta.1+build.5',
  openchamber: {
    apiVersion: 1,
    engines: { openchamber: '>=1.0.0' },
    contributes: {
      panel: { id: 'rich-general', name: 'Rich General', icon: 'window', entry: 'panel/index.html', dock: 'top', size: 40, mobile: true },
      background: { entry: 'background/index.html' },
      attach: { mode: 'dialog', entry: 'panel/attach.html' },
      page: { entry: 'panel/page.html', title: 'Rich Page', mobile: true },
      statusSection: { entry: 'status/index.html', source: { path: '/status', interval: 2000 }, title: 'Status', height: 120, defaultExpanded: true, requiresProject: true },
      capabilities: ['prompt', 'sessions', 'files', 'model', 'shells', 'knowledge', 'workflows', 'microphone', 'notify'],
      integration: {
        name: 'Acme', description: 'Acme integration',
        oauth: { authorizeUrl: 'https://acme.example/authorize', tokenUrl: 'https://acme.example/token', apiOrigin: 'https://api.acme.example', scopes: ['read', 'write'], account: { path: '/user', name: 'login' } },
        settings: [{ id: 'site', label: 'Site' }, { id: 'secret-key', label: 'Secret', secret: true }],
      },
      settings: [{ title: 'General', fields: [
        { id: 'name', label: 'Name', description: 'Display name', type: 'text', default: 'hello' },
        { id: 'compact', label: 'Compact', type: 'boolean', default: true },
        { id: 'view', label: 'View', type: 'select', options: [{ value: 'list', label: 'List' }, { value: 'grid', label: 'Grid' }], default: 'list' },
        { id: 'token', label: 'Token', type: 'text', secret: true },
      ] }],
      service: {
        entry: 'service/main.js', runtime: 'host',
        permissions: {
          sockets: ['/var/run/acme.sock', { id: 'named-socket', path: '/var/run/named.sock' }, { id: 'candidate-socket', candidates: { linux: ['/run/linux.sock'], darwin: ['/run/darwin.sock'], win32: ['\\\\.\\pipe\\acme'] } }],
          exec: ['git', 'node'],
        },
        provides: ['source-control', 'notifications', 'quota', 'opencode', 'browser'],
        surface: true, keepRunning: true,
        schedule: [{ id: 'tick', cron: '* * * * *', timezone: 'UTC' }],
      },
      filesystem: ['/tmp/acme/**', '~/.config/acme.json'],
      origins: ['https://fonts.example.com', 'https://api.example.com:8443'],
      urlSchemes: ['slack', 'ms-teams'],
      actions: [
        { id: 'open-msg', label: 'Open message', icon: 'chat-1', where: 'message', mode: 'open', roles: ['user', 'assistant'] },
        { id: 'bg-session', label: 'Background session', where: 'session', mode: 'background', payload: ['messages'] },
        { id: 'pick-sel', label: 'Pick selection', where: 'selection', display: 'both' },
      ],
      commands: [{ name: 'task-1', description: 'Run task' }],
      tools: [
        { match: 'acme_get', name: 'Tool Name', icon: 'search', title: '{input.id}', subtitle: '{output.summary}', inputCode: { field: 'id', language: 'json' }, hideInputPreview: true, output: 'card', card: {
          label: '{output.label}', title: '{output.title}', status: { value: '{output.status}', tones: { Done: 'success' } },
          fields: [{ label: 'Owner', value: '{output.owner}' }, { label: 'Priority', value: '{output.priority}' }],
          link: { label: 'Open', url: 'https://acme.example/{output.path}' }, open: { label: 'Show', item: '{output.id}' },
        } },
        { match: 'acme_code', output: 'code', language: 'json' },
        { match: 'acme_table', output: 'table', columns: ['a', 'b'] },
        { match: 'acme_text', output: 'text' },
      ],
      toolAccents: [
        { match: 'acme_*', agent: 'input.agent' },
        { match: 'acme_get', value: 'input.status', tones: { ok: 'success' } },
      ],
      providerLogos: { openrouter: 'logos/openrouter.svg', anthropic: 'logos/anthropic.png' },
      iconPacks: ['icons/pack.json', 'icons/other.json'],
      fileEditors: [{ id: 'checklist', title: 'Checklist', match: ['*.checklist.md', '*.list'], entry: 'editor/index.html', content: 'text' }],
      sourceControl: {
        wire: 1, label: 'Acme Git',
        terminology: { changeRequest: 'pullRequest', ci: 'checks' },
        referencePrefix: { changeRequest: '#', issue: '!' },
        repositoryPath: 'owner/name',
        instances: { defaultInstances: ['https://git.example.com'], custom: true, allowLoopbackHttp: true, allowPort: true, placeholder: 'https://git.example.com' },
        capabilities: {
          projects: true, issues: true, changeRequests: true, draftChangeRequests: true, draftConversion: true,
          merge: { methods: ['merge', 'squash', 'rebase'] }, ci: true, comments: true, commentEdit: true, reviews: true,
          state: true, labels: true, reviewers: true, reviewThreads: { reply: true, resolve: true },
          reviewDrafts: { fileComments: true }, reviewDismiss: 'others', reviewUndismiss: true,
          changeRequestPatch: true, liveSummaries: true, reviewModel: 'verdict', revisions: true,
        },
        login: { kind: 'service', hint: 'Sign in with Acme' },
        token: { header: 'private-token', scheme: 'none', scopes: ['read', 'write'], createPath: '/tokens/new' },
        transport: { httpsUsername: { kind: 'fixed', value: 'git-user' }, appendDotGitToHttpsClone: true },
        limits: { commentMaxLength: 1000, reviewerId: 'login', labelsMax: 10, reviewersMax: 5 },
        trackedItems: { batchLimit: 10 },
        presentation: {
          abbreviation: 'PR', promptNoun: 'pull request', sharedNumberSpace: true, iconPath: 'M0 0h1v1z',
          urls: { changeRequest: ['/{owner}/{repo}/pulls/{number}'], issue: ['/{owner}/{repo}/issues/{number}'], resolve: '/resolve' },
          features: { authorCanReview: true, issueCloseReason: true, issueAssignees: true, issueEdit: true, changeRequestEdit: true, baseChange: true, updateBranch: true, rebase: true, submitRequirements: true },
          changeRequestTemplates: ['.github/pull_request_template.md'],
        },
      },
      sessionEvents: { events: ['turn-finished', 'turn-failed', 'permission-asked', 'question-asked', 'turn-started', 'session-created', 'session-archived', 'session-deleted'], content: true },
      waits: [{ id: 'timer', title: 'Timer', description: 'Wait seconds', params: { seconds: { type: 'number', description: 'Seconds', required: true }, url: { type: 'string' } }, interval: 10000, stop: true }],
      notifications: { label: 'Acme Notify', instances: { kind: 'fixed', origin: 'https://notify.acme.example' }, token: { header: 'authorization', scheme: 'bearer', username: false, scopes: ['send'], createPath: '/tokens' } },
      quota: { providers: ['openrouter', 'anthropic'] },
      sessionControl: { content: true, answers: true },
      instructions: true, marks: true, providerAccounts: true,
      skills: 'skills',
      opencodePlugin: { entry: 'plugin', options: [
        { id: 'endpoint', label: 'Endpoint', type: 'string', description: 'API endpoint', placeholder: 'https://api.example.com', default: 'https://default.example.com' },
        { id: 'apiKey', label: 'API key', type: 'string', secret: true },
        { id: 'retries', label: 'Retries', type: 'number', min: 0, max: 10, step: 1, default: 3 },
        { id: 'verbose', label: 'Verbose', type: 'boolean', default: false },
        { id: 'tone', label: 'Tone', type: 'select', choices: [{ value: 'concise', label: 'Concise' }, { value: 'detailed', label: 'Detailed' }], default: 'concise' },
      ] },
      mentions: { label: 'Mentions label' },
      blocks: [
        { name: 'DeskChart', description: 'Chart block', args: ['title', 'values'], jsonArgs: ['values'], entry: 'blocks/chart.html', height: 140, answers: true },
        { name: 'DeskTable', description: 'Table block', args: ['rows'], entry: 'blocks/table.html' },
      ],
      links: { action: 'attach', identifier: { keys: ['ACME'] }, urls: { origin: 'https://acme.example', identifier: 'key-number', item: ['/items/{id}'] } },
      inlineWidgets: [{
        name: 'AcmeWidget', description: 'Widget desc', args: ['id', 'url'],
        triggers: { urls: { origin: 'https://acme.example', identifier: 'key-number', item: ['/items/{id}'] } },
        widget: { tone: 'info', parts: [
          { icon: 'search' },
          { text: 'Task {id}', tone: 'neutral', mono: true },
          { badge: 'New', tone: 'success' },
          { button: { icon: 'link', label: 'Open', title: 'Open item', action: { url: 'https://acme.example/items/{id}' } } },
          { progress: { value: 1, max: 2 } },
        ], action: { service: { path: '/widget', body: { key: '{id}' } } } },
        content: { path: '/widget' },
      }],
    },
  },
};

const richTracker: Json = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-tracker', name: 'Rich Tracker', icon: 'task' },
    service: { entry: 'service/main.js', runtime: 'host', provides: ['tracker'] },
    tracker: {
      wire: 1, label: 'Acme Tracker',
      instances: { kind: 'user', label: 'Server', placeholder: 'https://tracker.example.com' },
      auth: {
        token: { header: 'authorization', scheme: 'bearer', username: false, scopes: ['read'], createPath: '/tokens' },
        oauth: { authorizeUrl: 'https://tracker.example.com/authorize', tokenUrl: '/oauth/token', scopes: ['read'] },
        login: { kind: 'service', hint: 'Sign in with Acme' },
      },
      capabilities: { multipleAccounts: true, stateUpdate: true, children: true, labels: true, priority: true, fields: true, filters: { people: true, priority: true, saved: true }, projectMapping: true, sessionComments: true, comments: true },
      stateFilters: ['open', 'all', 'todo', 'done'],
      identifier: 'key-number',
      urls: { item: ['/items/{id}', '/{segments+}/items/{id}', '/search?q={id}'] },
    },
  } },
};

const richLifted: Json = {
  name: '@acme/lifted', version: '1.0.0',
  openchamber: { id: 'lifted-panel', name: 'Lifted Panel', icon: 'robot-2', apiVersion: 1, contributes: { panel: { entry: 'panel/index.html' }, service: { entry: 'service/main.js', runtime: 'host' }, sessionControl: { content: true }, instructions: true, skills: 'skills' } },
};

const richToken: Json = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-token', name: 'Rich Token', icon: 'plug', entry: 'panel/index.html' },
    attach: 'panel', page: true,
    integration: {
      name: 'Token Integration', description: 'Token integration',
      token: { apiOrigin: 'https://api.acme.example', account: { path: '/user', name: 'login' }, scheme: 'basic', usernameLabel: 'Username' },
      settings: [{ id: 'visibility', label: 'Visibility' }],
    },
  } },
};

const richHost: Json = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-host', name: 'Rich Host', icon: 'plug', entry: 'panel/index.html' },
    integration: { name: 'Linear', description: 'Host integration', host: { provider: 'linear' } },
    tools: [{ match: 'plain_tool', output: 'auto' }],
    toolAccents: [{ match: 'plain_tool', agent: 'input.agent' }],
    providerLogos: { openrouter: 'logos/openrouter.svg' },
    iconPacks: ['icons/pack.json'],
  } },
};

const richSourceAlt: Json = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-source-alt', name: 'Rich Source Alt', icon: 'git' },
    service: { entry: 'service/main.js', runtime: 'host', provides: ['source-control'], permissions: { sockets: [{ id: 'sock', candidates: { linux: ['/tmp/sock'] } }] } },
    sourceControl: {
      wire: 1, label: 'Alt Git',
      terminology: { changeRequest: 'mergeRequest', ci: 'pipeline' },
      referencePrefix: { changeRequest: '!', issue: '#' },
      repositoryPath: 'namespace/name',
      instances: { defaultInstances: [], custom: true, allowLoopbackHttp: false, allowPort: false, placeholder: 'namespace/name' },
      capabilities: { merge: false, reviewDismiss: 'own', reviewModel: 'votes', reviewDrafts: { fileComments: false } },
      token: { header: 'authorization', scheme: 'basic', username: true, scopes: [], createPath: '/profile/tokens' },
      transport: { httpsUsername: { kind: 'login' }, appendDotGitToHttpsClone: false },
      limits: { commentMaxLength: 1, reviewerId: 'numeric', labelsMax: 0, reviewersMax: 0 },
      trackedItems: { batchLimit: 1 },
      presentation: {
        abbreviation: 'MR', promptNoun: 'merge request', sharedNumberSpace: false,
        urls: { changeRequest: ['/{namespace+}/{repo}/-/merge_requests/{number}'], issue: ['/{namespace+}/{repo}/-/issues/{number}'] },
        features: {},
        changeRequestTemplates: [],
      },
    },
  } },
};

const richNotifyAlt: Json = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-notify-alt', name: 'Rich Notify Alt', icon: 'bell' },
    service: { entry: 'service/main.js', runtime: 'host', provides: ['notifications'] },
    notifications: {
      label: 'User Notify',
      instances: { kind: 'user', label: 'Receiver', placeholder: 'https://notify.example.com' },
      token: { header: 'private-token', scheme: 'none', scopes: [], createPath: '/new-token' },
    },
  } },
};

const richTrackerAlt: Json = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-tracker-alt', name: 'Rich Tracker Alt', icon: 'task' },
    service: { entry: 'service/main.js', runtime: 'host', provides: ['tracker'] },
    tracker: {
      wire: 1, label: 'Fixed Tracker',
      instances: { kind: 'fixed', origin: 'https://tracker.example.com' },
      auth: { token: { header: 'private-token', scheme: 'none', scopes: [] }, login: { kind: 'service', hint: 'Sign in' } },
      capabilities: {},
      stateFilters: ['open', 'all'],
      identifier: 'number',
      urls: { item: ['/{segments+}/items?key={id}'] },
    },
  } },
};

const richLinksOpen: Json = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-links-open', name: 'Rich Links', icon: 'link', entry: 'panel/index.html' },
    page: true,
    links: { action: 'open', identifier: { keys: ['ABC'] }, urls: { origin: 'https://*.example.com', identifier: 'short-code', item: ['/items/{id}'] } },
    attach: true,
    statusSection: true,
    commands: [{ name: 'cmd' }],
  } },
};

const richAttachFalse: Json = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-attach-false', name: 'Rich Attach False', icon: 'window' },
    background: { entry: 'background/index.html' },
    attach: false,
    actions: [{ id: 'bg-action', label: 'Background action', where: 'message', mode: 'background' }],
    filesystem: ['/tmp/**'],
    origins: ['https://example.com'],
    urlSchemes: ['slack'],
  } },
};

const richWidgetsOnly: Json = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-widgets', name: 'Rich Widgets', icon: 'window', entry: 'panel/index.html' },
    service: { entry: 'service/main.js', runtime: 'host' },
    blocks: [{ name: 'PlainBlock', description: 'Block', args: ['url'], entry: 'blocks/plain.html' }],
    inlineWidgets: [
      { name: 'BlockWidget', description: 'Uses block', args: ['url'], triggers: { urls: { origin: 'https://example.com', identifier: 'short-code', item: ['/w/{id}'] } }, widget: { parts: [{ button: { label: 'Go', title: 'Go {url}', action: { block: { name: 'PlainBlock', args: { url: '{url}' } } } } }] } },
      { name: 'ContentWidget', description: 'Uses content', args: ['id'], triggers: { urls: { origin: 'https://example.com', identifier: 'number', item: ['/n/{id}'] } }, content: { path: '/content' } },
    ],
  } },
};

const richPluginString: Json = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-plugin-string', name: 'Rich Plugin String', icon: 'window' },
    opencodePlugin: 'plugin-dir',
  } },
};

const richOpencodeMerge: Json = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-merge', name: 'Rich Merge', icon: 'git' },
    service: { entry: 'service/main.js', runtime: 'host', provides: ['source-control'] },
    sourceControl: {
      wire: 1, label: 'Merge Git', terminology: { changeRequest: 'change', ci: 'checks' },
      referencePrefix: { changeRequest: '~', issue: '~' }, repositoryPath: 'owner/name',
      instances: { defaultInstances: ['https://a.example.com', 'https://b.example.com', 'https://c.example.com', 'https://d.example.com'], custom: true, allowLoopbackHttp: true, allowPort: true, placeholder: 'placeholder' },
      capabilities: { merge: { methods: ['submit'] } },
      token: { header: 'authorization', scheme: 'token', scopes: [], createPath: '/tokens' },
      transport: { httpsUsername: { kind: 'login' }, appendDotGitToHttpsClone: false },
      limits: { commentMaxLength: 1000000, reviewerId: 'login', labelsMax: 100, reviewersMax: 50 },
      trackedItems: { batchLimit: 50 },
      presentation: { abbreviation: 'C', promptNoun: 'change', sharedNumberSpace: true, urls: { changeRequest: ['/{owner}/{repo}/c/{number}'], issue: ['/{owner}/{repo}/i/{number}'] }, features: {}, changeRequestTemplates: ['.template.md'] },
    },
  } },
};

const richWait: Json = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-wait', name: 'Rich Wait', icon: 'timer' },
    service: { entry: 'service/main.js', runtime: 'host' },
    waits: [{ id: 'wait-one', title: 'Wait One', description: 'Waits', params: { count: { type: 'number' }, flag: { type: 'boolean' }, text: { type: 'string' } }, interval: 3600000 }],
  } },
};

export const bases = {
  'rich-general': richGeneral,
  'rich-tracker': richTracker,
  'rich-lifted': richLifted,
  'rich-token': richToken,
  'rich-host': richHost,
  'rich-source-alt': richSourceAlt,
  'rich-notify-alt': richNotifyAlt,
  'rich-tracker-alt': richTrackerAlt,
  'rich-links-open': richLinksOpen,
  'rich-attach-false': richAttachFalse,
  'rich-widgets-only': richWidgetsOnly,
  'rich-plugin-string': richPluginString,
  'rich-merge': richOpencodeMerge,
  'rich-wait': richWait,
} satisfies Record<string, Json>;
