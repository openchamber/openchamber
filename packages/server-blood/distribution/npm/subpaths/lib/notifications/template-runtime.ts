import path from 'node:path';
import { binding } from '../../native.js';
import { directoryReachability } from '../directory-reachability/index.js';
import { GIT_LAUNCH_DIRECTORY, launchesFrom } from '../git/git-launch.js';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import { isString } from './inputs.js';
import type { JsonValue } from './contracts.js';
import type {
  createNotificationTemplateRuntime as Create, NotificationTemplateSource as Source, NotificationTemplateInfo as Info,
  NotificationTemplateSettings as Settings, NotificationTemplateVariableValues as Values,
} from '../../../contracts/lib/notifications/template-runtime.js';

type Runtime = ReturnType<typeof Create>;
const extract = binding<(parts: Info['parts'], limit: number, fallback: boolean) => string>('account.templateText');
const target = binding<(rows: JsonValue[], id: JsonValue | undefined) => Info['parts']>('account.templateTarget');
const accept = binding<Runtime['shouldApplyResolvedTemplateMessage']>('account.templateAccept');
const name = binding<(value: string, model: boolean, split: RegExp) => string>('account.readyName');
const trim = (value: Info['title']) => isString(value) ? value.trim() : '';
const object = (value: JsonValue | undefined): Values | null => value && Object(value) === value ? Object(value) : null;
const normalize = (value: string) => value.replace(/\/+$/, '');
const folder = (value: string) => normalize(value).split('/').filter(Boolean).pop() ?? '';
const timed = <T>(task: PromiseLike<T>) => Promise.race([task,
  new Promise<never>((_, reject) => setTimeout(() => reject(new Error('git timeout')), 3000))]);

async function request(source: Source, id: string, messages: boolean) {
  const url = source.buildOpenCodeUrl(`/api/session/${encodeURIComponent(id)}${messages ? '/message' : ''}`, '');
  const response = await source.fetchImpl(messages ? `${url}?limit=5` : url, {
    method: 'GET', headers: { Accept: 'application/json', ...source.getOpenCodeAuthHeaders() },
    signal: AbortSignal.timeout(messages ? 3000 : 2000),
  });
  if (!response.ok) {
    if (!messages) console.warn(`[Notification] fetchSessionInfo: ${response.status} for session ${id}`);
    return null;
  }
  const body: JsonValue = await response.json().catch(() => null);
  return object(messages ? body : unwrapOpenCodeResponse(body));
}

export const createNotificationTemplateRuntime: typeof Create = ({
  readSettingsFromDisk, buildOpenCodeUrl, getOpenCodeAuthHeaders, resolveGitBinaryForSpawn,
  resolvePrimaryWorktreeRoot = async root => ({ root }), chatRoots = [],
}) => {
  const host: Source = { buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl: (...args) => fetch(...args) };
  const roots = chatRoots.filter(Boolean).map(root => path.resolve(root));
  const titles = new Map<string, string>();
  const sessions = new Map<string, { at: number; data: Values }>();
  async function session(id: string, source: Source) {
    const cached = !source.isSpace && sessions.get(id);
    if (cached && Date.now() - cached.at < 60000) return cached.data;
    try {
      const data = await request(source, id, false);
      if (data && !source.isSpace) sessions.set(id, { at: Date.now(), data });
      return data;
    } catch (error) {
      console.warn(`[Notification] fetchSessionInfo failed for ${id}:`, error instanceof Error ? error.message || error : error);
      return null;
    }
  }
  async function project(settings: Settings, directory: string) {
    const resolved = path.resolve(directory);
    if (roots.some(root => root === resolved || resolved.startsWith(root + path.sep))) return 'Chats';
    const find = (dir: string) => Array.isArray(settings.projects)
      && settings.projects.find(entry => isString(entry?.path) && normalize(entry.path) === normalize(dir));
    let match = find(directory);
    if (!match) {
      const root = await timed(resolvePrimaryWorktreeRoot(directory)).then(value => value.root, () => '');
      if (root) match = find(root);
    }
    return match && isString(match.path) ? trim(match.label) || folder(match.path) : folder(directory);
  }
  async function branch(directory: string) {
    if (!directory || await directoryReachability.isUnreachable(directory)) return '';
    try {
      const { simpleGit } = await import('../git/simple-git-loader.js');
      const git = launchesFrom(simpleGit({ baseDir: GIT_LAUNCH_DIRECTORY, spawnOptions: { windowsHide: true },
        binary: resolveGitBinaryForSpawn(), unsafe: { allowUnsafeCustomBinary: true } }), directory);
      return (await timed(git.revparse(['--abbrev-ref', 'HEAD']))).trim();
    } catch { return ''; }
  }
  return {
    formatProjectLabel: label => label ? label.trim() : '',
    resolveNotificationTemplate: (template, values) => isString(template)
      ? template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? '')) : '',
    shouldApplyResolvedTemplateMessage: accept,
    fetchFreeZenModels: async () => [],
    resolveZenModel: async override => trim(override) || trim((await readSettingsFromDisk().catch(() => null))?.zenModel),
    extractTextFromParts: (parts, limit = 0) => extract(parts, limit, true),
    extractLastMessageText(payload, limit = 0) {
      const info = payload?.properties?.info;
      return info ? extract(info.parts || payload?.properties?.parts, limit, true) || extract(info.content, limit, false) : '';
    },
    async fetchLastAssistantMessageText(id, message, limit = 0, source = host) {
      if (!id) return '';
      try {
        const rows = (await request(source, id, true))?.data;
        return Array.isArray(rows) ? extract(target(rows, message), limit, true) : '';
      } catch { return ''; }
    },
    maybeCacheSessionInfoFromEvent(payload, { spaceId } = {}) {
      if (spaceId || (payload?.type !== 'session.created' && payload?.type !== 'session.updated')) return;
      const { id, title } = payload.properties?.info ?? {};
      if (isString(id) && id && isString(title) && title) titles.set(id, title);
    },
    async buildTemplateVariables(payload, id, source = host, template = null) {
      const props = payload?.properties;
      const info = props?.info ?? {};
      const local = !source.isSpace;
      let reading: ReturnType<typeof session> | undefined;
      const read = (key: string) => reading ??= session(key, source);
      let title = props?.sessionTitle || object(props?.session)?.title || (isString(info.sessionTitle) && info.sessionTitle)
        || (local && id && titles.get(id)) || '';
      if (!title && id) {
        const value = (await read(id))?.title;
        if (isString(value)) {
          title = value;
          if (local && value) titles.set(id, value);
        }
      }
      const wants = (key: string) => !template || `${template.title}${template.message}`.includes(`{${key}}`);
      const remote = wants('project_name') ? source.projectNameOf : undefined;
      const machine = wants('machine_name') ? source.machineNameOf : undefined;
      let worktree = '';
      let label = '';
      if (local || remote) {
        const directory = trim(props?.directory) || (id && trim(object((await read(id))?.location)?.directory)) || '';
        if (local) worktree = directory;
        else if (remote && directory) label = await remote(directory);
      }
      try {
        const settings = await readSettingsFromDisk();
        if (worktree) label = await project(settings, worktree);
        else if (!source.projectNameOf && Array.isArray(settings.projects)) {
          const active = settings.activeProjectId;
          const entry = isString(active) && active ? settings.projects.find(row => row?.id === active) : settings.projects[0];
          worktree = isString(entry?.path) ? entry.path : '';
          label = trim(entry?.label) || worktree.split('/').pop() || '';
        }
      } catch { if (worktree && !label) label = folder(worktree); }
      const model = isString(info.modelID) ? info.modelID.trim() : trim(Object(info.model).modelID);
      const ref = await branch(worktree);
      return {
        project_name: label.trim(), machine_name: await machine?.().catch(() => '') ?? '', worktree, branch: ref,
        session_name: title, agent_name: name(trim(info.agent) || trim(info.mode), false, /[-_\s]+/),
        model_name: model ? name(model, false, /[-_]+/) : 'Assistant', last_message: '', session_id: id || '',
      };
    },
  };
};
