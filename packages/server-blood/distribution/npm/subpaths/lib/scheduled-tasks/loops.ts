import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import os from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { binding } from '../../native.js';
import { directoryReachability } from '../directory-reachability/index.js';
import { controlErrorFields } from '../openchamber-control/error.js';
import { findWorktreeRoot, getAncestors, realPathOrResolved } from '../opencode/config-files.js';
import { parseMdFile, writeMdFile } from '../opencode/markdown-files.js';
import { MAX_TASK_CHECK_LENGTH, MAX_TASK_NAME_LENGTH } from '../projects/task-text-limits.js';
import { isRecord } from '../shared/guards.js';
import { approvePersonalLoop, personalLoopNeedsApproval, personalLoopWasImported } from './personal-loop-files.js';
import type * as API from '../../../contracts/lib/scheduled-tasks/loops.js';
export type { DiscoveredLoop, LoopFile, LoopDefinition } from '../../../contracts/lib/scheduled-tasks/loops.js';

const root = (path: string) => join(path, '.agents', 'loops');
const personal = () => root(os.homedir());
const inPersonal = (file: string) => realPathOrResolved(dirname(file)) === realPathOrResolved(personal());
const imported = (file: string) => inPersonal(file) && personalLoopWasImported(file);
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const importId = (file: string) => `loop:account:${digest(basename(file))}`;
const parse = binding<(file: string, document: ReturnType<typeof parseMdFile>, nameLimit: number, checkLimit: number) =>
  API.LoopDefinition | null>('loops.definition');
const discover = binding<(files: API.LoopFile[], source: typeof imported, read: typeof API.parseLoopDefinition,
  held: typeof personalLoopNeedsApproval, fingerprint: typeof API.loopFingerprint, id: typeof importId) =>
  API.DiscoveredLoop[]>('loops.discover');
export const parseLoopDefinition: typeof API.parseLoopDefinition = file => {
  let document;
  try { document = parseMdFile(file); }
  catch (error) {
    console.warn(`[loops] skipped malformed loop file ${file}:`, controlErrorFields(error)?.message ?? error);
    return null;
  }
  return parse(file, document, MAX_TASK_NAME_LENGTH, MAX_TASK_CHECK_LENGTH);
};
export const loopFingerprint: typeof API.loopFingerprint = ({ name, schedule, execution }) =>
  digest(JSON.stringify({ name, schedule, execution }));
export const isLoopCheckApproved: typeof API.isLoopCheckApproved = (file, check, approvals) => {
  if (dirname(resolve(file)) === personal()) return !personalLoopNeedsApproval(file);
  if (inPersonal(file) && personalLoopNeedsApproval(file)) return false;
  const definition = parseLoopDefinition(file);
  return !!definition && definition.execution.check === check && approvals[file] === loopFingerprint(definition);
};
export const setLoopFileEnabled: typeof API.setLoopFileEnabled = (file, enabled) => {
  if (!parseLoopDefinition(file)) return false;
  const { frontmatter, body } = parseMdFile(file);
  const fields = isRecord(frontmatter) ? { ...frontmatter } : {};
  writeMdFile(file, { ...fields, enabled: Boolean(enabled) }, body);
  if (enabled && inPersonal(file)) approvePersonalLoop(file);
  return true;
};
function files(directory: string, scope: API.LoopFile['scope']): API.LoopFile[] {
  try {
    return readdirSync(directory, { withFileTypes: true })
      .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
      .map(entry => join(directory, entry.name)).sort().map(filePath => ({ filePath, scope }));
  } catch (error) {
    const code = controlErrorFields(error)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return [];
    throw error;
  }
}
export const discoverLoopFiles: typeof API.discoverLoopFiles = project => {
  const roots = new Set<string>();
  const local: API.LoopFile[] = [];
  if (project) for (const ancestor of getAncestors(project, findWorktreeRoot(project) || resolve(project))) {
    const folder = root(ancestor);
    const physical = realPathOrResolved(folder);
    if (roots.has(physical)) continue;
    roots.add(physical);
    local.push(...files(folder, 'project'));
  }
  return roots.has(realPathOrResolved(personal())) ? local : [...files(personal(), 'user'), ...local];
};
export const discoverLoops: typeof API.discoverLoops = project =>
  discover(discoverLoopFiles(project), imported, parseLoopDefinition, personalLoopNeedsApproval, loopFingerprint, importId);
export const readProjectLoops: typeof API.readProjectLoops = async (projectPath, logger) => {
  if (await directoryReachability.isUnreachable(projectPath)) return null;
  const roots = [personal(), ...getAncestors(projectPath, findWorktreeRoot(projectPath) || projectPath).map(root)];
  if ((await Promise.all(roots.map(directoryReachability.isUnreachable))).includes(true)) return null;
  try { return discoverLoops(projectPath); }
  catch (error) {
    logger.warn?.('[ScheduledTasks] kept the saved loop tasks: their folder could not be read',
      { projectPath, error: String(controlErrorFields(error)?.message ?? error) });
    return null;
  }
};
