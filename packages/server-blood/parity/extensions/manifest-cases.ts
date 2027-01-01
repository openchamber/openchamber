import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, appendFileSync, writeFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const OLD = process.argv[2] ?? '';
if (!OLD) throw new Error('Usage: manifest-cases.ts <built old checkout>');
const SDK = `${OLD}/packages/sdk/src`;
const OUT_DIR = path.join(import.meta.dir, '../../domains/ocmanifest');

const { parseManifestJson } = await import(`${SDK}/parse.ts`);
const { guestIconPackSchema, guestIconPacksSchema } = await import(`${SDK}/icon-schemas.ts`);
const { guestInlineWidgetSchema } = await import(`${SDK}/inline-widget-schemas.ts`);

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

const richGeneral = {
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

const richTracker = {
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

const richLifted = {
  name: '@acme/lifted', version: '1.0.0',
  openchamber: { id: 'lifted-panel', name: 'Lifted Panel', icon: 'robot-2', apiVersion: 1, contributes: { panel: { entry: 'panel/index.html' }, service: { entry: 'service/main.js', runtime: 'host' }, sessionControl: { content: true }, instructions: true, skills: 'skills' } },
};

const richToken = {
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

const richHost = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-host', name: 'Rich Host', icon: 'plug', entry: 'panel/index.html' },
    integration: { name: 'Linear', description: 'Host integration', host: { provider: 'linear' } },
    tools: [{ match: 'plain_tool', output: 'auto' }],
    toolAccents: [{ match: 'plain_tool', agent: 'input.agent' }],
    providerLogos: { openrouter: 'logos/openrouter.svg' },
    iconPacks: ['icons/pack.json'],
  } },
};

const richSourceAlt = {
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

const richNotifyAlt = {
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

const richTrackerAlt = {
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

const richLinksOpen = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-links-open', name: 'Rich Links', icon: 'link', entry: 'panel/index.html' },
    page: true,
    links: { action: 'open', identifier: { keys: ['ABC'] }, urls: { origin: 'https://*.example.com', identifier: 'short-code', item: ['/items/{id}'] } },
    attach: true,
    statusSection: true,
    commands: [{ name: 'cmd' }],
  } },
};

const richAttachFalse = {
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

const richWidgetsOnly = {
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

const richPluginString = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-plugin-string', name: 'Rich Plugin String', icon: 'window' },
    opencodePlugin: 'plugin-dir',
  } },
};

const richOpencodeMerge = {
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

const richWait = {
  openchamber: { apiVersion: 1, contributes: {
    panel: { id: 'rich-wait', name: 'Rich Wait', icon: 'timer' },
    service: { entry: 'service/main.js', runtime: 'host' },
    waits: [{ id: 'wait-one', title: 'Wait One', description: 'Waits', params: { count: { type: 'number' }, flag: { type: 'boolean' }, text: { type: 'string' } }, interval: 3600000 }],
  } },
};

const bases: Record<string, unknown> = {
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
};

type Segment = string | number;
type Mut = { op: 'set' | 'remove' | 'dup'; path: Segment[]; value?: unknown };

function getAt(root: any, path: Segment[]): any {
  let cur = root;
  for (const p of path) cur = cur[p];
  return cur;
}

function applyMut(base: any, mut: Mut): any {
  const root = clone(base);
  if (mut.op === 'dup') {
    const arr = getAt(root, mut.path);
    arr.push(clone(arr[0]));
    return root;
  }
  if (mut.op === 'remove') {
    const parent = getAt(root, mut.path.slice(0, -1));
    delete parent[mut.path[mut.path.length - 1] as any];
    return root;
  }
  const parent = getAt(root, mut.path.slice(0, -1));
  parent[mut.path[mut.path.length - 1] as any] = clone(mut.value);
  return root;
}

function walk(value: unknown, path: Segment[], out: Segment[][]) {
  out.push(path);
  if (Array.isArray(value)) {
    value.forEach((item, i) => walk(item, [...path, i], out));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) walk(v, [...path, k], out);
  }
}

const normPath = (path: Segment[]) => path.map((p) => (typeof p === 'number' ? '*' : p)).join('.');

const stringLimits: Record<string, number[]> = {
  'openchamber.contributes.panel.name': [1],
  'openchamber.contributes.statusSection.title': [60],
  'openchamber.contributes.statusSection.source.path': [2000],
  'openchamber.contributes.actions.*.id': [64],
  'openchamber.contributes.actions.*.label': [40],
  'openchamber.contributes.commands.*.name': [24],
  'openchamber.contributes.commands.*.description': [80],
  'openchamber.contributes.tools.*.match': [1, 128],
  'openchamber.contributes.tools.*.name': [40],
  'openchamber.contributes.tools.*.title': [200],
  'openchamber.contributes.tools.*.subtitle': [200],
  'openchamber.contributes.tools.*.inputCode.field': [1, 128],
  'openchamber.contributes.tools.*.inputCode.language': [32],
  'openchamber.contributes.tools.*.language': [32],
  'openchamber.contributes.tools.*.columns.*': [64],
  'openchamber.contributes.tools.*.card.fields.*.label': [40],
  'openchamber.contributes.tools.*.card.link.label': [40],
  'openchamber.contributes.tools.*.card.open.label': [40],
  'openchamber.contributes.fileEditors.*.title': [60],
  'openchamber.contributes.fileEditors.*.match.*': [128],
  'openchamber.contributes.waits.*.title': [40],
  'openchamber.contributes.waits.*.description': [200],
  'openchamber.contributes.waits.*.params.*.description': [200],
  'openchamber.contributes.blocks.*.description': [120],
  'openchamber.contributes.inlineWidgets.*.description': [120],
  'openchamber.contributes.inlineWidgets.*.widget.parts.*.text': [120],
  'openchamber.contributes.inlineWidgets.*.widget.parts.*.badge': [40],
  'openchamber.contributes.inlineWidgets.*.widget.parts.*.button.label': [40],
  'openchamber.contributes.inlineWidgets.*.widget.parts.*.button.title': [120],
  'openchamber.contributes.inlineWidgets.*.widget.parts.*.button.action.url': [2048],
  'openchamber.contributes.links.identifier.keys.*': [32],
  'openchamber.contributes.links.urls.item.*': [256],
  'openchamber.contributes.mentions.label': [40],
  'openchamber.contributes.settings.*.title': [120],
  'openchamber.contributes.settings.*.fields.*.id': [64],
  'openchamber.contributes.settings.*.fields.*.label': [120],
  'openchamber.contributes.settings.*.fields.*.description': [500],
  'openchamber.contributes.settings.*.fields.*.default': [2000],
  'openchamber.contributes.settings.*.fields.*.options.*.value': [120],
  'openchamber.contributes.settings.*.fields.*.options.*.label': [120],
  'openchamber.contributes.integration.name': [1],
  'openchamber.contributes.integration.description': [1],
  'openchamber.contributes.integration.token.usernameLabel': [64],
  'openchamber.contributes.integration.settings.*.label': [1],
  'openchamber.contributes.service.permissions.exec.*': [128],
  'openchamber.contributes.service.permissions.sockets.*': [512],
  'openchamber.contributes.service.schedule.*.timezone': [64],
  'openchamber.contributes.service.schedule.*.id': [64],
  'openchamber.contributes.sourceControl.label': [64],
  'openchamber.contributes.sourceControl.instances.placeholder': [256],
  'openchamber.contributes.sourceControl.token.scopes.*': [64],
  'openchamber.contributes.sourceControl.token.createPath': [256],
  'openchamber.contributes.sourceControl.presentation.abbreviation': [8],
  'openchamber.contributes.sourceControl.presentation.urls.changeRequest.*': [256],
  'openchamber.contributes.sourceControl.presentation.urls.issue.*': [256],
  'openchamber.contributes.sourceControl.presentation.changeRequestTemplates.*': [256],
  'openchamber.contributes.notifications.label': [64],
  'openchamber.contributes.notifications.instances.placeholder': [256],
  'openchamber.contributes.notifications.token.scopes.*': [64],
  'openchamber.contributes.notifications.token.createPath': [256],
  'openchamber.contributes.tracker.label': [64],
  'openchamber.contributes.tracker.instances.placeholder': [256],
  'openchamber.contributes.tracker.auth.token.scopes.*': [64],
  'openchamber.contributes.tracker.auth.token.createPath': [256],
  'openchamber.contributes.tracker.auth.oauth.scopes.*': [64],
  'openchamber.contributes.tracker.stateFilters.*': [32],
  'openchamber.contributes.tracker.urls.item.*': [256],
  'openchamber.contributes.providerLogos.*': [500],
  'openchamber.contributes.iconPacks.*': [500],
  'openchamber.contributes.opencodePlugin.entry': [1],
  'openchamber.contributes.opencodePlugin.options.*.label': [64],
  'openchamber.contributes.opencodePlugin.options.*.description': [240],
  'openchamber.contributes.opencodePlugin.options.*.placeholder': [128],
  'openchamber.contributes.opencodePlugin.options.*.default': [4096],
  'openchamber.contributes.opencodePlugin.options.*.choices.*.value': [128],
  'openchamber.contributes.opencodePlugin.options.*.choices.*.label': [64],
  'openchamber.contributes.origins.*': [64],
  'openchamber.contributes.urlSchemes.*': [32],
  'openchamber.contributes.filesystem.*': [256],
  'openchamber.version': [64],
};

const numberLimits: Record<string, { min?: number; max?: number }> = {
  'openchamber.contributes.panel.size': { min: 24, max: 480 },
  'openchamber.contributes.statusSection.source.interval': { min: 1000, max: 60000 },
  'openchamber.contributes.statusSection.height': { min: 24, max: 480 },
  'openchamber.contributes.blocks.*.height': { min: 24, max: 960 },
  'openchamber.contributes.waits.*.interval': { min: 10000, max: 3600000 },
  'openchamber.contributes.sourceControl.limits.commentMaxLength': { min: 1, max: 1000000 },
  'openchamber.contributes.sourceControl.limits.labelsMax': { min: 0, max: 100 },
  'openchamber.contributes.sourceControl.limits.reviewersMax': { min: 0, max: 50 },
  'openchamber.contributes.sourceControl.trackedItems.batchLimit': { min: 1, max: 50 },
};

const arrayLimits: Record<string, { min?: number; max?: number }> = {
  'openchamber.contributes.capabilities': { min: 1, max: 9 },
  'openchamber.contributes.filesystem': { min: 1, max: 16 },
  'openchamber.contributes.origins': { min: 1, max: 8 },
  'openchamber.contributes.urlSchemes': { min: 1, max: 8 },
  'openchamber.contributes.actions': { min: 1, max: 8 },
  'openchamber.contributes.commands': { min: 1, max: 8 },
  'openchamber.contributes.tools': { min: 1, max: 16 },
  'openchamber.contributes.toolAccents': { min: 1, max: 16 },
  'openchamber.contributes.iconPacks': { min: 1, max: 8 },
  'openchamber.contributes.fileEditors': { min: 1, max: 8 },
  'openchamber.contributes.blocks': { min: 1, max: 4 },
  'openchamber.contributes.inlineWidgets': { min: 1, max: 8 },
  'openchamber.contributes.waits': { min: 1, max: 8 },
  'openchamber.contributes.sessionEvents.events': { min: 1, max: 8 },
  'openchamber.contributes.settings': { min: 1, max: 8 },
  'openchamber.contributes.settings.*.fields': { min: 1, max: 32 },
  'openchamber.contributes.sourceControl.instances.defaultInstances': { min: 0, max: 4 },
  'openchamber.contributes.sourceControl.token.scopes': { max: 32 },
  'openchamber.contributes.notifications.token.scopes': { max: 32 },
  'openchamber.contributes.tracker.auth.token.scopes': { max: 32 },
  'openchamber.contributes.tracker.auth.oauth.scopes': { max: 32 },
  'openchamber.contributes.tracker.stateFilters': { min: 2, max: 16 },
  'openchamber.contributes.tracker.urls.item': { min: 1, max: 8 },
  'openchamber.contributes.quota.providers': { max: 16 },
  'openchamber.contributes.service.permissions.sockets': { max: 32 },
  'openchamber.contributes.service.permissions.exec': { max: 32 },
  'openchamber.contributes.service.provides': { min: 1, max: 6 },
  'openchamber.contributes.service.schedule': { min: 1, max: 8 },
  'openchamber.contributes.actions.*.roles': { min: 1, max: 2 },
  'openchamber.contributes.actions.*.payload': { max: 1 },
  'openchamber.contributes.fileEditors.*.match': { min: 1, max: 16 },
  'openchamber.contributes.sourceControl.presentation.urls.changeRequest': { max: 8 },
  'openchamber.contributes.sourceControl.presentation.urls.issue': { max: 8 },
  'openchamber.contributes.sourceControl.presentation.changeRequestTemplates': { max: 8 },
  'openchamber.contributes.blocks.*.args': { max: 8 },
  'openchamber.contributes.blocks.*.jsonArgs': { max: 8 },
  'openchamber.contributes.links.identifier.keys': { min: 1, max: 8 },
  'openchamber.contributes.links.urls.item': { min: 1, max: 8 },
  'openchamber.contributes.inlineWidgets.*.args': { max: 4 },
  'openchamber.contributes.inlineWidgets.*.triggers.urls.item': { min: 1, max: 8 },
  'openchamber.contributes.inlineWidgets.*.widget.parts': { min: 1, max: 16 },
  'openchamber.contributes.opencodePlugin.options': { max: 32 },
  'openchamber.contributes.opencodePlugin.options.*.choices': { min: 1, max: 32 },
  'openchamber.contributes.waits.*.params': { max: 8 },
  'openchamber.contributes.tools.*.columns': { min: 1, max: 16 },
  'openchamber.contributes.tools.*.card.fields': { min: 1, max: 8 },
  'openchamber.contributes.tools.*.card.status.tones': { max: 16 },
};


function plainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function sameValue(a: any, b: any): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (!sameValue(a[i], b[i])) return false;
    return true;
  }
  if (plainObject(a) && plainObject(b)) {
    const ak = Object.keys(a), bk = Object.keys(b);
    if (ak.length !== bk.length) return false;
    for (let i = 0; i < ak.length; i += 1) {
      if (ak[i] !== bk[i]) return false;
      if (!sameValue(a[ak[i]], b[bk[i]])) return false;
    }
    return true;
  }
  return false;
}
function diffWants(a: any, b: any, at: Segment[], ops: any[]) {
  if (b === undefined) { ops.push({ op: 'remove', path: at }); return; }
  if (sameValue(a, b)) return;
  if (!plainObject(a) || !plainObject(b)) {
    ops.push({ op: 'set', path: at, value: b });
    return;
  }
  const ak = Object.keys(a), bk = Object.keys(b);
  const kept = ak.filter((k) => Object.prototype.hasOwnProperty.call(b, k));
  if (bk.length < kept.length || kept.some((k, i) => bk[i] !== k)) {
    ops.push({ op: 'set', path: at, value: b });
    return;
  }
  for (const k of ak) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) ops.push({ op: 'remove', path: [...at, k] });
  }
  for (const k of kept) diffWants(a[k], b[k], [...at, k], ops);
  for (let i = kept.length; i < bk.length; i += 1) ops.push({ op: 'set', path: [...at, bk[i]], value: b[bk[i]] });
}

function mutationKey(m: Mut) {
  return JSON.stringify(m);
}

const cases: string[] = [];
const seen = new Set<string>();
const mutationsSeen = new Set<string>();

function addDirect(text: string, host: string) {
  const key = `${host}\u0000${text}`;
  if (seen.has(key)) return;
  seen.add(key);
  let want: any;
  if (host === '') {
    const r = parseManifestJson(text);
    want = r.ok ? { ok: true, version: r.version ?? '', manifest: r.manifest } : r.code === 'host-too-old' ? { required: (r as any).required } : { ok: false, code: r.code, message: r.message };
  } else {
    const r = parseManifestJson(text, { hostVersion: host });
    want = r.ok ? { ok: true, version: (r as any).version ?? '', manifest: r.manifest } : r.code === 'host-too-old' ? { required: (r as any).required } : { ok: false, code: r.code, message: r.message };
  }
  cases.push(JSON.stringify({ text, host, want }));
}

function addNamed(name: string, text: string, host: string) {
  const key = `${host}\u0000${text}`;
  let namePart: Record<string, unknown> = {};
  if (!seen.has(key) || !names.has(name)) {
    // Named base lines are also direct cases; avoid duplicating an already emitted identical text line by only naming on first emission.
  }
  let want: any;
  if (host === '') {
    const r = parseManifestJson(text);
    want = r.ok ? { ok: true, version: r.version ?? '', manifest: r.manifest } : r.code === 'host-too-old' ? { required: (r as any).required } : { ok: false, code: r.code, message: r.message };
  } else {
    const r = parseManifestJson(text, { hostVersion: host });
    want = r.ok ? { ok: true, version: (r as any).version ?? '', manifest: r.manifest } : r.code === 'host-too-old' ? { required: (r as any).required } : { ok: false, code: r.code, message: r.message };
  }
  if (seen.has(key)) return;
  seen.add(key);
  names.set(name, text);
  cases.push(JSON.stringify({ name, text, host, want }));
}

const names = new Map<string, string>();

const baseWants = new Map<string, any>();
function addMutation(baseName: string, base: any, mut: Mut, host = '') {
  const mkey = `${baseName}\u0000${host}\u0000${mutationKey(mut)}`;
  if (mutationsSeen.has(mkey)) return;
  mutationsSeen.add(mkey);
  const mutated = applyMut(base, mut);
  const text = JSON.stringify(mutated);
  if (!baseWants.has(baseName)) {
    const b = parseManifestJson(JSON.stringify(base));
    baseWants.set(baseName, b.ok ? { version: b.version ?? '', manifest: b.manifest } : null);
  }
  const bw = baseWants.get(baseName);
  let want: any;
  if (host === '') {
    const r = parseManifestJson(text);
    if (r.ok && bw) {
      const ops: any[] = [];
      diffWants(bw.manifest, r.manifest, [], ops);
      want = { ok: true, version: r.version ?? '', manifestPatch: ops };
    } else want = r.ok ? { ok: true, version: r.version ?? '', manifest: r.manifest } : r.code === 'host-too-old' ? { required: (r as any).required } : { ok: false, code: r.code, message: r.message };
  } else {
    const r = parseManifestJson(text, { hostVersion: host });
    if (r.ok && bw) {
      const ops: any[] = [];
      diffWants(bw.manifest, r.manifest, [], ops);
      want = { ok: true, version: (r as any).version ?? '', manifestPatch: ops };
    } else want = r.ok ? { ok: true, version: (r as any).version ?? '', manifest: r.manifest } : r.code === 'host-too-old' ? { required: (r as any).required } : { ok: false, code: r.code, message: r.message };
  }
  cases.push(JSON.stringify({ base: baseName, mut, host, want }));
}

// Direct examples and SDK test captures.
for (const file of readdirSync(path.join(OLD, 'packages/sdk/examples'))) {
  const p = path.join(OLD, 'packages/sdk/examples', file, 'package.json');
  if (existsSync(p)) {
    const text = readFileSync(p, 'utf8');
    addDirect(text, '');
    addDirect(text, '2.12.1');
  }
}
const extRoot = path.join(OLD, 'packages/extensions');
if (existsSync(extRoot)) {
  for (const entry of readdirSync(extRoot)) {
    const p = path.join(extRoot, entry, 'package.json');
    if (existsSync(p)) {
      const text = readFileSync(p, 'utf8');
      addDirect(text, '');
      addDirect(text, '2.12.1');
    }
  }
}

const tmp = mkdtempSync(path.join(os.tmpdir(), 'ocmanifest-extract-'));
try {
  const src = path.join(tmp, 'src');
  cpSync(SDK, src, { recursive: true });
  const linker = path.join(SDK, '../node_modules');
  if (!existsSync(path.join(src, 'node_modules'))) symlinkSync(linker, path.join(src, 'node_modules'));
  const log = path.join(tmp, 'inputs.jsonl');
  let parse = readFileSync(path.join(src, 'parse.ts'), 'utf8');
  parse = parse.replace("import { z } from 'zod';", "import { z } from 'zod';\nimport { appendFileSync } from 'node:fs';\nconst __log = (kind: string, a: unknown) => { try { appendFileSync(" + JSON.stringify(log) + ", JSON.stringify({kind,text: typeof a === 'string' ? a : JSON.stringify(a)})+'\\n'); } catch {} };");
  parse = parse.replace('export const parseManifest = (document: ManifestDocument): ParseManifestResult => {', 'export const parseManifest = (document: ManifestDocument): ParseManifestResult => {\n  __log(\'parseManifest\', document);');
  parse = parse.replace('export function parseManifestJson(json: string, options?: ManifestHostCheck): ParseManifestResult | HostTooOld {\n  try {', 'export function parseManifestJson(json: string, options?: ManifestHostCheck): ParseManifestResult | HostTooOld {\n  __log(\'parseManifestJson\', json);\n  try {');
  writeFileSync(path.join(src, 'parse.ts'), parse);
  const run = spawnSync(process.execPath, ['test', 'parse.test.ts', 'opencode-plugin.test.ts'], { cwd: src, encoding: 'utf8' });
  if (run.status !== 0) {
    console.error(run.stdout, run.stderr);
    throw new Error('old sdk tests failed');
  }
  for (const line of readFileSync(log, 'utf8').split('\n')) {
    if (!line) continue;
    const row = JSON.parse(line);
    addDirect(row.text, '');
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

// Handcrafted edge cases.
for (const text of [
  '', ' ', '{', 'null', 'true', '1', '"x"', '[]', '{}',
  '{"openchamber":null}', '{"openchamber":[]}', '{"openchamber":"x"}', '{"openchamber":1}',
  '{"apiVersion":1,"contributes":{}}',
  '{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}',
  '{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}},"apiVersion":1}',
  '{"apiVersion":1,"apiVersion":2}',
  '{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}},"x":1,"b":2}',
  '{"apiVersion":1,"contributes":{"panel":{"icon":"window","name":"A","id":"a","name":"B"}}}',
  '{"apiVersion":1,"panel":{"10":1,"2":2,"a":3,"02":4,"1":5}}',
  '{"apiVersion":1,"contributes":{"panel":{"id":"a\\u002db","name":"\\u00a0A\\u00a0","icon":"window"}}}',
  '{"apiVersion":1,"contributes":{"panel":{"id":"\\ud83d\\ude00","name":"A","icon":"window"}}}',
  '{"apiVersion":1,"contributes":{"panel":{"id":"😀","name":"A","icon":"window"}}}',
  '{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"\\u00a0\\u2028A\\u2029\\ufeff","icon":"window"}}}',
  '{"engines":{"openchamber":"9.9.9"},"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}',
  '{"openchamber":{"engines":{"openchamber":"9.9.9"},"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"openchamber":{"engines":{"openchamber":">=2.12.1"},"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"openchamber":{"engines":{"openchamber":">=2.12.2"},"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"openchamber":{"engines":{"openchamber":"v2.12.1"},"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"openchamber":{"engines":{"openchamber":"  >=2.12.1  "},"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"version":" 1.0.0 ","openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"version":"1.0.0\\n","openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"version":1,"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}}}}',
  '{"openchamber":{"apiVersion":1.0,"contributes":{"panel":{"id":"a","name":"A","icon":"window","size":40.0}}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window","size":40.5}}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window","size":1e2}}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window","size":9007199254740992}}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"},"origins":["https://user:pass@example.com","https://example.com/","https://example.com:443/","https://example.com:444/","http://example.com","https://*.example.com","https://localhost","https://127.0.0.1","https://EXAMPLE.com","https://example.com?x","https://example.com#x"]}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"},"links":{"action":"open","urls":{"origin":"https://*.example.com","identifier":"number","item":["/x/{id}"]}},"page":true}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"},"links":{"action":"attach","urls":{"origin":"https://*.example.com","identifier":"number","item":["/x/{id}"]}}}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"},"origins":["https://example.com"],"origins":["https://other.com"]}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"}},"contributes":{"panel":{"id":"b","name":"B","icon":"window"}}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"},"settings":[{"title":"T","fields":[{"id":"x","label":"X","type":"text","default":1}]}]}}}',
  '{"openchamber":{"apiVersion":1,"contributes":{"panel":{"id":"a","name":"A","icon":"window"},"tools":[{"match":"x","output":"code","language":1}]}}}',
]) {
  addDirect(text, '');
  addDirect(text, '2.12.1');
}

// Rich bases and systematic mutations.
for (const [name, value] of Object.entries(bases)) {
  const text = JSON.stringify(value);
  addNamed(name, text, '');
  addDirect(text, '2.12.1');
  const paths: Segment[][] = [];
  walk(value, [], paths);
  for (const p of paths) {
    if (p.length === 0) {
      addMutation(name, value, { op: 'set', path: ['__extra__'], value: true });
      continue;
    }
    const cur = getAt(value, p);
    const norm = normPath(p);
    const last = p[p.length - 1];
    const canRemove = typeof last === 'string';
    if (canRemove) {
      addMutation(name, value, { op: 'remove', path: p });
    }
    addMutation(name, value, { op: 'set', path: p, value: null });
    let wrong: unknown = 'x';
    if (typeof cur === 'string') wrong = 123;
    else if (typeof cur === 'number') wrong = 'x';
    else if (typeof cur === 'boolean') wrong = 'x';
    else if (Array.isArray(cur)) wrong = 'x';
    else if (cur && typeof cur === 'object') wrong = 'x';
    addMutation(name, value, { op: 'set', path: p, value: wrong });
    if (typeof cur === 'string') {
      addMutation(name, value, { op: 'set', path: p, value: '' });
      if (cur !== '') addMutation(name, value, { op: 'set', path: p, value: `  ${cur}  ` });
      for (const limit of stringLimits[norm] ?? []) {
        if (limit > 0) {
          addMutation(name, value, { op: 'set', path: p, value: 'a'.repeat(Math.max(0, limit - 1)) });
          addMutation(name, value, { op: 'set', path: p, value: 'a'.repeat(limit + 1) });
        }
      }
    } else if (typeof cur === 'number') {
      addMutation(name, value, { op: 'set', path: p, value: 0 });
      addMutation(name, value, { op: 'set', path: p, value: -1 });
      addMutation(name, value, { op: 'set', path: p, value: cur + 0.5 });
      addMutation(name, value, { op: 'set', path: p, value: 9007199254740992 });
      const lim = numberLimits[norm];
      if (lim) {
        for (const side of [lim.min, lim.max]) {
          if (side === undefined) continue;
          addMutation(name, value, { op: 'set', path: p, value: side - 1 });
          addMutation(name, value, { op: 'set', path: p, value: side + 1 });
        }
      }
    } else if (typeof cur === 'boolean') {
      addMutation(name, value, { op: 'set', path: p, value: !cur });
    } else if (Array.isArray(cur)) {
      addMutation(name, value, { op: 'set', path: p, value: [] });
      if (cur.length > 0) addMutation(name, value, { op: 'dup', path: p });
      const lim = arrayLimits[norm];
      if (lim) {
        if (lim.min !== undefined && lim.min > 0) {
          addMutation(name, value, { op: 'set', path: p, value: cur.slice(0, Math.max(0, lim.min - 1)) });
        }
        if (lim.max !== undefined) {
          const fill = cur.length > 0 ? clone(cur[0]) : 'x';
          const tooMany = clone(cur);
          while (tooMany.length < lim.max + 1) tooMany.push(clone(fill));
          addMutation(name, value, { op: 'set', path: p, value: tooMany });
        }
      }
    } else if (cur && typeof cur === 'object') {
      addMutation(name, value, { op: 'set', path: p, value: {} });
      addMutation(name, value, { op: 'set', path: [...p, '__extra__'], value: true });
    }
  }
  // Mutate unknown key and duplicate-ish keys on every object path.
  for (const p of paths) {
    const cur = getAt(value, p);
    if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
      addMutation(name, value, { op: 'set', path: [...p, '__extra__'], value: true });
    }
  }
}

// Additional engine host checks.
for (const [name, value] of Object.entries(bases)) {
  const c = clone(value) as any;
  if (!c.openchamber) continue;
  c.openchamber.engines = { openchamber: '9.9.9' };
  const text = JSON.stringify(c);
  addDirect(text, '2.12.1');
  addDirect(text, '');
  const c2 = clone(c) as any;
  c2.openchamber.engines = { openchamber: '>=2.12.1' };
  addDirect(JSON.stringify(c2), '2.12.1');
  const c3 = clone(c) as any;
  c3.openchamber.engines = { openchamber: '>=2.12.2' };
  addDirect(JSON.stringify(c3), '2.12.1');
}

writeFileSync(path.join(OUT_DIR, 'cases.jsonl'), cases.join('\n') + '\n');

// Icon pack and inline widget corpora.
const iconOut: string[] = [];
const iconSeen = new Set<string>();
const iconDocs: unknown[] = [
  { id: 'pack-one', name: 'Pack One', tint: true, icons: { home: 'icons/home.png' }, details: { home: 'Home icon' } },
  { id: 'pack-two', name: 'Pack Two', icons: { logo: 'icons/logo.PNG', deep: 'a/b/c/d/e/f/g/h/i/j/k/l/m/n/o/p/file.png' } },
  { id: 'pack.json', name: 'Name with dot', icons: { a: 'x.png' } },
  { id: 'K1._-', name: '  Trimmed  ', icons: { 'a._-': 'icons/a.png' } },
];
function addIconDirect(value: unknown) {
  const text = JSON.stringify(value);
  if (iconSeen.has(text)) return;
  iconSeen.add(text);
  const r = guestIconPackSchema.safeParse(value);
  iconOut.push(JSON.stringify({ text, want: r.success ? { ok: true, value: r.data } : { ok: false } }));
}
function addIconsList(list: unknown[]) {
  const text = JSON.stringify(list);
  if (iconSeen.has(`list:${text}`)) return;
  iconSeen.add(`list:${text}`);
  const r = guestIconPacksSchema.safeParse(list);
  iconOut.push(JSON.stringify({ text: text, list: true, want: r.success ? { ok: true, value: r.data } : { ok: false } }));
}
const iconMutPaths: Segment[][] = [];
for (const v of iconDocs) {
  addIconDirect(v);
  iconMutPaths.length = 0;
  walk(v, [], iconMutPaths);
  for (const p of iconMutPaths) {
    if (p.length === 0) continue;
    const cur = getAt(v, p);
    const m: any = clone(v);
    const parent = getAt(m, p.slice(0, -1));
    for (const repl of [null, 123, '', '  x  ', 'a'.repeat(129), 'a'.repeat(500), '.hidden.png', 'x.jpg', 'x.PNG']) {
      parent[p[p.length - 1] as any] = repl;
      addIconDirect(m);
    }
    if (typeof cur === 'string') {
      for (const n of [1, 128, 129, 500, 501]) {
        parent[p[p.length - 1] as any] = 'a'.repeat(n);
        addIconDirect(m);
      }
    }
    if (typeof cur === 'number') {
      for (const repl of [-1, 0, 1, 1.5, 23, 24, 25]) {
        parent[p[p.length - 1] as any] = repl;
        addIconDirect(m);
      }
    }
    if (typeof cur === 'boolean') {
      parent[p[p.length - 1] as any] = !cur;
      addIconDirect(m);
    }
    if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
      parent[p[p.length - 1] as any] = {};
      addIconDirect(m);
      const withExtra = clone(v) as any;
      const ep = getAt(withExtra, p);
      ep.__extra__ = true;
      addIconDirect(withExtra);
    }
    if (Array.isArray(cur)) {
      parent[p[p.length - 1] as any] = [];
      addIconDirect(m);
      parent[p[p.length - 1] as any] = [...clone(cur), ...clone(cur)];
      addIconDirect(m);
    }
    const withNull = clone(v) as any;
    getAt(withNull, p.slice(0, -1))[p[p.length - 1] as any] = null;
    addIconDirect(withNull);
  }
}
for (const extra of [
  null, {}, [], 'x', 1, true,
  { id: 'a', name: 'A', icons: {} },
  { id: 'a', name: 'A', icons: { x: 'a.png' }, details: { y: 'missing' } },
  { id: 'a', name: 'A', icons: { x: 'a.png' }, details: { x: 'ok' } },
  { id: 'a', name: 'A', icons: { x: 'a.png' }, __proto__: 1 },
  JSON.parse('{"id":"a","name":"A","icons":{"__proto__":"a.png"}}'),
  { id: 'a', name: 'A', icons: { x: 'a.png' }, tint: 'yes' },
  { id: 'a', name: 'A', icons: { x: 'a.png' }, tint: false },
]) addIconDirect(extra);
for (const list of [
  [iconDocs[0], iconDocs[0]],
  [iconDocs[0], iconDocs[1]],
  [],
  [iconDocs[0], iconDocs[1], iconDocs[2], iconDocs[3]],
  [iconDocs[0], iconDocs[0], iconDocs[0], iconDocs[0], iconDocs[0], iconDocs[0], iconDocs[0], iconDocs[0], iconDocs[0]],
  [{ id: 'a', name: 'A', icons: { x: 'a.png' } }, null],
  'x', null, {},
]) addIconsList(list as unknown[]);
writeFileSync(path.join(OUT_DIR, 'icons.jsonl'), iconOut.join('\n') + '\n');

const widgetOut: string[] = [];
const widgetSeen = new Set<string>();
const widgets: unknown[] = [
  { tone: 'neutral', parts: [{ icon: 'search' }, { text: 'Hello', tone: 'info', mono: false }, { badge: 'Badge', tone: 'warning' }, { button: { icon: 'link', label: 'Open', title: 'Open it', action: { url: 'https://example.com/x' } } }, { progress: { value: 0, max: 1 } }], action: { service: { path: '/widget', body: { a: 1, b: [true, null, 'x'] } } } },
  { parts: [{ icon: 'pack:pack_name:icon-id' }], action: { block: { name: 'DeskChart', args: { url: 'x' } } } },
  { parts: [{ icon: 'IB' }], action: { block: { name: 'DeskChart' } } },
  { parts: [{ button: { label: 'L', title: 'T', action: { url: 'http://example.com/a' } } }] },
  { parts: [{ button: { title: 'T', action: { url: 'https://example.com/{url}' } } }] },
  { parts: [{ text: 'x' }] },
  { tone: 'default', parts: [{ text: 'x' }] },
];
function addWidgetDirect(value: unknown) {
  const text = JSON.stringify(value);
  if (widgetSeen.has(text)) return;
  widgetSeen.add(text);
  const r = guestInlineWidgetSchema.safeParse(value);
  widgetOut.push(JSON.stringify({ text, want: r.success ? { ok: true, value: r.data } : { ok: false } }));
}
for (const w of widgets) {
  addWidgetDirect(w);
  const paths: Segment[][] = [];
  walk(w, [], paths);
  for (const p of paths) {
    if (p.length === 0) continue;
    const cur = getAt(w, p);
    for (const repl of [null, 123, '', '  x  ', true, [], {}, 'https://user:pass@example.com/a', 'ftp://example.com/a', 'https://example.com/a', '/x', 'a'.repeat(129), 'a'.repeat(2049)]) {
      const m = clone(w) as any;
      getAt(m, p.slice(0, -1))[p[p.length - 1] as any] = repl;
      addWidgetDirect(m);
    }
    if (typeof cur === 'number') {
      for (const repl of [-1, 0, 1, 1.5, 2, 3]) {
        const m = clone(w) as any;
        getAt(m, p.slice(0, -1))[p[p.length - 1] as any] = repl;
        addWidgetDirect(m);
      }
    }
    if (typeof cur === 'string') {
      for (const n of [0, 1, 120, 121, 40, 41, 2048, 2049]) {
        const m = clone(w) as any;
        getAt(m, p.slice(0, -1))[p[p.length - 1] as any] = 'a'.repeat(n);
        addWidgetDirect(m);
      }
    }
    if (Array.isArray(cur)) {
      const m = clone(w) as any;
      getAt(m, p.slice(0, -1))[p[p.length - 1] as any] = [];
      addWidgetDirect(m);
      const m2 = clone(w) as any;
      const arr = getAt(m2, p);
      arr.push(...clone(arr));
      addWidgetDirect(m2);
    }
    if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
      const m = clone(w) as any;
      getAt(m, p)[`__extra__`] = true;
      addWidgetDirect(m);
    }
  }
}
for (const x of [null, {}, [], 'x', 1, true, { parts: [] }, { parts: [{ text: 'x' }], __extra__: 1 }]) addWidgetDirect(x);
writeFileSync(path.join(OUT_DIR, 'widgets.jsonl'), widgetOut.join('\n') + '\n');

const size = statSync(path.join(OUT_DIR, 'cases.jsonl')).size;
console.log(JSON.stringify({ cases: cases.length, bytes: size, icons: iconOut.length, widgets: widgetOut.length }));
