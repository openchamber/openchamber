// An isolated OpenChamber server for benches that run real agent sessions: its
// own HOME, XDG folders and data folder, this checkout's pinned OpenCode, and
// copies of the credentials for the providers under test. The caller supplies
// the demo project (`writeProject`, returns its first commit) and the OpenCode
// config (`writeConfig`).

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { bundledOpenCodeServerEnv, devOpenCodeEnv } from './bundled-opencode-server.mjs';

if (!process.versions.bun) await import('../../packages/web/scripts/register-server-sources.mjs');
const { withoutInjectedEnv } = await import('../../packages/web/server/lib/injected-env.js');

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REAL_OPENCODE_DB = path.join(os.homedir(), '.local/share/opencode/opencode.db');

// The shell running the bench may belong to an OpenChamber session, and its
// OpenCode and OpenChamber variables can point the instance at a real server
// (OPENCODE_HOST, OPENCODE_PORT, skip-start) or its passwords. Git variables
// such as GIT_DIR would point git at a real repository. None of them pass.
// CLAUDE_CONFIG_DIR would send Claude Agent's Claude Code to a real config folder.
export const isolatedEnv = (base) => Object.fromEntries(Object.entries(base)
  .filter(([key]) => key !== 'OPENCODE' && key !== 'CLAUDE_CONFIG_DIR' && !/^(OPENCODE|OPENCHAMBER|GIT)_/.test(key)));
export const GIT_ENV = isolatedEnv(process.env);
export const git = (directory, args, options = {}) => spawnSync('git', ['-C', directory, ...args], { encoding: 'utf8', env: GIT_ENV, ...options });

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const log = (...args) => console.log(new Date().toISOString().slice(11, 19), ...args);

export const parseModel = (text) => {
  const [ref, variant] = text.split('#');
  const slash = ref.indexOf('/');
  if (slash < 1) throw new Error(`Model ${text} is not provider/model`);
  return { providerID: ref.slice(0, slash), id: ref.slice(slash + 1), ...(variant ? { variant } : {}), label: text };
};

export const listFiles = (root, skip) => {
  const files = [];
  const walk = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (skip(full)) continue;
      if (entry.isDirectory()) walk(full);
      else files.push(full);
    }
  };
  if (fs.existsSync(root)) walk(root);
  return files;
};

// `instances` gets the instance before anything can fail, so the one cleanup
// path stops its server and deletes its folder, credential copies included.
export const createInstance = async ({ mode, apiPort, models, instances, writeProject, writeConfig, folderPrefix = 'tool-use-bench', env: extraEnv = {} }) => {
  const providers = [...new Set(models.map((model) => model.providerID))];
  const apiBase = `http://localhost:${apiPort}`;
  if (await fetch(apiBase).then(() => true, () => false)) throw new Error(`Port ${apiPort} is taken; pass another --port`);
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${folderPrefix}-${mode}-`)));
  const instance = { mode, root, apiBase, pgid: null, baseline: new Map(), projectId: null };
  instances.push(instance);
  const dirs = Object.fromEntries(['proj', 'home', 'xdg', 'data', 'cache', 'state', 'oc'].map((name) => [name, path.join(root, name)]));
  instance.dirs = dirs;
  for (const directory of Object.values(dirs)) fs.mkdirSync(directory, { recursive: true });
  instance.initialCommit = writeProject(dirs.proj);
  writeConfig(path.join(dirs.xdg, 'opencode'), instance);
  fs.writeFileSync(path.join(dirs.oc, 'settings.json'), JSON.stringify({
    projects: [{ id: 'bench', path: dirs.proj, addedAt: 1 }],
    activeProjectId: 'bench',
    agentControlToolEnabled: true,
    agentScheduleToolEnabled: true,
    agentWebToolEnabled: true,
    agentMemoryToolEnabled: true,
    agentKnowledgeToolEnabled: true,
    agentNotifyToolEnabled: true,
    agentRenderToolEnabled: true,
    agentSecretToolEnabled: true,
    agentWorkflowToolEnabled: true,
  }, null, 2));

  if (providers.includes('claude-agent')) writeClaudeLogin(dirs.home);
  const env = isolatedEnv(withoutInjectedEnv(process.env));
  Object.assign(env, {
    HOME: dirs.home,
    BUN_INSTALL_CACHE_DIR: dirs.cache,
    XDG_CONFIG_HOME: dirs.xdg,
    XDG_DATA_HOME: dirs.data,
    XDG_CACHE_HOME: dirs.cache,
    XDG_STATE_HOME: dirs.state,
    OPENCHAMBER_DATA_DIR: dirs.oc,
    // A CLI the caller names, else this checkout's pinned OpenCode, the one the desktop app bundles.
    ...devOpenCodeEnv(process.env, () => bundledOpenCodeServerEnv(REPO_ROOT)),
    OPENCHAMBER_RELAY_HOST: 'off',
    ...extraEnv,
  });
  // The API server alone: the bench needs no UI, and `bun run dev` instances
  // started side by side clear each other's Vite cache in the repository.
  const logFile = fs.openSync(path.join(root, 'server.log'), 'a');
  const start = () => {
    instance.pgid = spawn('bun', ['server/index.js', '--port', String(apiPort)], { cwd: path.join(REPO_ROOT, 'packages/web'), env, detached: true, stdio: ['ignore', logFile, logFile] }).pid;
  };
  start();
  await waitForApi(instance);
  // OpenCode creates its database on first start, and provider plugins (the
  // ChatGPT sign-in among them) read credentials only when they start: copy
  // them into the fresh database, then start again.
  await copyCredentials(instance, providers);
  await stopAndWait(instance);
  await waitForPortFree(apiBase);
  start();
  await waitForApi(instance);
  await waitForModels(instance, models);
  const settings = await api(instance, 'GET', '/api/config/settings');
  instance.projectId = settings.projects?.find((project) => project.path === dirs.proj)?.id;
  if (!instance.projectId) throw new Error(`${mode}: the demo project is not registered`);
  // What the data folder holds once the server has started, to return to before every run.
  for (const file of listFiles(dirs.oc, (full) => full.startsWith(path.join(dirs.oc, 'run')))) {
    instance.baseline.set(file, fs.readFileSync(file));
  }
  log(`${mode}: instance ready at ${instance.apiBase} (${root})`);
  return instance;
};

export const waitForPortFree = async (apiBase) => {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (!(await fetch(apiBase).then(() => true, () => false))) return;
    await sleep(1000);
  }
  throw new Error(`${apiBase} did not stop`);
};

// Claude Agent runs the user's Claude Code, which finds its login through the
// account in ~/.claude.json and the token in the macOS login keychain. The
// isolated HOME gets only the account fields, none of the user's projects or
// servers, and a link to the keychain folder, which `security` looks up under
// $HOME. Deleting the folder removes the link, never the keychains.
export const writeClaudeLogin = (home) => {
  const real = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8'));
  const login = Object.fromEntries(['oauthAccount', 'userID', 'hasCompletedOnboarding'].filter((key) => key in real).map((key) => [key, real[key]]));
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify(login), { mode: 0o600 });
  fs.mkdirSync(path.join(home, 'Library'), { recursive: true });
  fs.symlinkSync(path.join(os.homedir(), 'Library/Keychains'), path.join(home, 'Library/Keychains'));
};

export const api = async (instance, method, route, body) => {
  const response = await fetch(`${instance.apiBase}${route}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-opencode-directory': encodeURIComponent(instance.dirs.proj) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${route}: ${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
};

export const waitForApi = async (instance) => {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    try {
      const sessions = await api(instance, 'GET', `/api/session?directory=${encodeURIComponent(REPO_ROOT)}`);
      // A list with sessions means the instance reads real data: stop before writing anything.
      if ((sessions.data ?? []).length > 0) throw new Error('The instance sees real sessions; isolation failed');
      return;
    } catch (error) {
      if (String(error.message).includes('isolation failed')) throw error;
      await sleep(2000);
    }
  }
  throw new Error(`${instance.mode}: the API did not start; see ${instance.root}/server.log`);
};

// OpenCode 2 keeps provider credentials in its database. The isolated one gets
// copies of the rows for the providers under test, and the whole folder is
// deleted when the run ends.
export const copyCredentials = async (instance, providers) => {
  const database = path.join(instance.dirs.data, 'opencode/opencode.db');
  const list = providers.map((provider) => `'${provider.replaceAll("'", '')}'`).join(',');
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const result = spawnSync('sqlite3', [database, `attach '${REAL_OPENCODE_DB}' as real; insert or ignore into credential select * from real.credential where integration_id in (${list});`], { encoding: 'utf8' });
    if (result.status === 0) return;
    await sleep(2000);
  }
  throw new Error(`${instance.mode}: could not copy provider credentials`);
};

// A provider can be listed before its models are: Claude Agent learns them
// from Claude Code a few seconds later, and a prompt sent before that fails
// with "Model unavailable".
export const waitForModels = async (instance, models) => {
  const wanted = models.map((model) => `${model.providerID}/${model.id}`);
  let missing = wanted;
  for (let attempt = 0; attempt < 45; attempt += 1) {
    const response = await api(instance, 'GET', '/api/model');
    const known = new Set((response.data ?? []).map((model) => `${model.providerID}/${model.modelID}`));
    missing = wanted.filter((model) => !known.has(model));
    if (missing.length === 0) return;
    await sleep(2000);
  }
  throw new Error(`${instance.mode}: models ${missing.join(', ')} did not become available`);
};

export const stopInstance = (instance) => {
  if (instance.pgid) try { process.kill(-instance.pgid, 'SIGTERM'); } catch {}
};

export const groupAlive = (pgid) => {
  try { process.kill(-pgid, 0); return true; } catch { return false; }
};

// The server stops its OpenCode on SIGTERM; a group still alive after that
// gets SIGKILL, and only then is the folder touched.
export const stopAndWait = async (instance) => {
  if (!instance.pgid) return;
  stopInstance(instance);
  for (let attempt = 0; attempt < 20 && groupAlive(instance.pgid); attempt += 1) await sleep(500);
  if (groupAlive(instance.pgid)) try { process.kill(-instance.pgid, 'SIGKILL'); } catch {}
};

// --keep leaves the folder for inspection, without the copied credentials.
export const scrubCredentials = (instance) => {
  const database = path.join(instance.dirs.data, 'opencode/opencode.db');
  if (!fs.existsSync(database)) return true;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (spawnSync('sqlite3', [database, 'delete from credential;']).status === 0) return true;
    spawnSync('sleep', ['1']);
  }
  return false;
};

export const listSessions = async (instance) => (await api(instance, 'GET', `/api/session?directory=${encodeURIComponent(instance.dirs.proj)}`)).data ?? [];

export const interruptAll = async (instance) => {
  for (const session of await listSessions(instance)) {
    await api(instance, 'POST', `/api/session/${session.id}/interrupt`).catch(() => undefined);
  }
};
