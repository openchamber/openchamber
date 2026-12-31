import assert from 'node:assert/strict';
import child from 'node:child_process';
import Module, { createRequire, syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const extensionPath = process.argv[2];
const require = createRequire(`${extensionPath}/package.json`);
const attempted = [];
const requests = [];
const connected = process.argv.includes('--connected');
const originalWithResolvers = Promise.withResolvers;
let eventSignal;
const apiUrl = 'http://127.0.0.1:49191';
function deny() {
  attempted.push('blocked');
  throw new Error('No network or subprocesses during activation');
}
for (const name of ['spawn', 'exec', 'execFile', 'fork', 'spawnSync', 'execSync', 'execFileSync']) child[name] = deny;
net.Socket.prototype.connect = deny;
syncBuiltinESMExports();
globalThis.fetch = async (input, init) => {
  const url = new URL(input.url ?? input);
  if (url.origin !== apiUrl) deny();
  requests.push(url.pathname);
  if (connected) {
    if (url.pathname === '/api/info') return Response.json({ version: '2.6.7' });
    if (url.pathname === '/api/event') {
      eventSignal = init?.signal ?? input.signal;
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"type":"server.connected","data":{}}\n\n'));
          eventSignal.addEventListener('abort', () => controller.close(), { once: true });
        },
      });
      return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
    }
    return Response.json({ data: {} });
  }
  return Response.json({ error: 'Offline' }, { status: 503 });
};
const commands = new Map();
const views = new Map();
const warnings = [];
const noop = () => {};
class Disposable {
  constructor(dispose = noop) { this.dispose = dispose; }
  static from(...items) { return new Disposable(() => items.forEach(item => item.dispose())); }
}
const listen = () => new Disposable();
const register = map => (id, value) => {
  assert.ok(!map.has(id));
  map.set(id, value);
  return new Disposable(() => map.delete(id));
};
const uri = path => ({ fsPath: path, path, scheme: 'file', toString: () => pathToFileURL(path).href });
const vscode = {
  version: '1.85.0',
  ExtensionMode: { Production: 1, Development: 2 },
  Disposable, EventEmitter: class { event = listen; fire = noop; dispose = noop; },
  Uri: { file: uri, joinPath: (base, ...paths) => uri([base.fsPath, ...paths].join('/')) },
  l10n: { t: value => value }, env: { appName: 'Code', language: 'en' },
  extensions: { getExtension: () => undefined },
  commands: { registerCommand: register(commands), executeCommand: async () => undefined },
  workspace: {
    onDidChangeTextDocument: listen, registerTextDocumentContentProvider: listen,
    workspaceFolders: [], isTrusted: false, onDidChangeConfiguration: listen, onDidChangeWorkspaceFolders: listen,
    getConfiguration: () => ({ get: (name, fallback) => name === 'apiUrl' ? apiUrl : fallback }),
  },
  window: {
    onDidChangeTextEditorSelection: listen, tabGroups: { all: [], onDidChangeTabs: listen, onDidChangeTabGroups: listen },
    showWarningMessage: message => warnings.push(message),
    createOutputChannel: () => ({ appendLine: noop, append: noop, show: noop, dispose: noop }),
    registerWebviewViewProvider: register(views), registerWebviewPanelSerializer: listen,
    registerCustomEditorProvider: listen, onDidChangeActiveColorTheme: listen,
    onDidChangeWindowState: listen, onDidChangeActiveTextEditor: listen,
    activeColorTheme: { kind: 2 }, state: { focused: true },
  },
  comments: { createCommentController: () => ({ dispose: noop }) },
};
const load = Module._load;
Module._load = function (id, ...args) {
  return id === 'vscode' ? vscode : load.call(this, id, ...args);
};
const state = { get: (key, fallback) => key === 'openchamber.sidebarAutoMoveAttempted' ? true : fallback, update: async () => {} };
const context = { extensionPath, extensionMode: 1, extensionUri: uri(extensionPath), subscriptions: [], workspaceState: state,
  globalState: state, extension: { packageJSON: require('./package.json') }, globalStorageUri: uri(process.env.HOME) };
assert.equal(context.extension.packageJSON.engines.vscode, `^${vscode.version}`);
assert.equal(context.extension.packageJSON.devDependencies['@types/vscode'], vscode.version);
const extension = require(extensionPath);
try {
  await extension.activate(context);
  assert.ok(commands.has('openchamber.openSidebar') && views.has('openchamber.chatView'));
  assert.equal(await commands.get('openchamber.openSidebar')(), false);
  assert.deepEqual(warnings, ['OpenChamber: Chat sidebar is not ready']);
  const expected = connected ? '/api/event' : '/api/info';
  for (let i = 0; i < 50 && !requests.includes(expected); i++) await delay(20);
  assert.ok(requests.includes(expected), `Expected ${expected}, saw ${requests}`);
  if (connected) {
    assert.ok(requests.includes('/api/session/active'));
    assert.equal(eventSignal?.aborted, false);
  }
  assert.equal(Promise.withResolvers, originalWithResolvers);
  console.log('VSIX activation in synthetic API host', commands.size, requests);
} finally {
  await extension.deactivate();
  for (const item of context.subscriptions.reverse()) item.dispose();
  assert.equal(attempted.length, 0);
}
assert.equal(commands.size, 0);
assert.equal(views.size, 0);
if (connected) assert.equal(eventSignal.aborted, true);
