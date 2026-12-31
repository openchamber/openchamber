import { createRealpathCache } from '../path-realpath-cache.js';
import { directoryReachability, directoryUnreachableError } from '../directory-reachability/index.js';
import { hasProperties, isString } from '../shared/guards.js';
import type * as API from '../../../contracts/lib/projects/project-directory-runtime.js';
export type * from '../../../contracts/lib/projects/project-directory-runtime.js';

type Runtime = ReturnType<typeof API.createProjectDirectoryRuntime>;
const empty = (error: string | null) => ({ directory: null, requestedDirectory: null, error });
const display = (result: API.ProjectDirectoryValidation) => result.ok
  ? { directory: result.directory, requestedDirectory: result.requestedDirectory, error: null } : empty(result.error);
const required = 'Directory parameter or active project is required';
function decode(header: string | string[]) {
  try { return decodeURIComponent(String(header)); }
  catch { return header; }
}
export const createProjectDirectoryRuntime: typeof API.createProjectDirectoryRuntime = ({
  fsPromises, path, normalizeDirectoryPath, sanitizeProjects, readSettingsFromDiskMigrated, getReadSettingsFromDiskMigrated,
  checkDirectory = directoryReachability.check, refuseDirectory = () => null, noProjectDirectory = null,
}) => {
  const cache = createRealpathCache({ realpath: fsPromises.realpath.bind(fsPromises) });
  const resolveDirectoryCandidate: Runtime['resolveDirectoryCandidate'] = input =>
    isString(input) && input.trim() ? path.resolve(normalizeDirectoryPath(input.trim())) : null;
  const validateDirectoryPath: Runtime['validateDirectoryPath'] = async input => {
    const requestedDirectory = resolveDirectoryCandidate(input);
    if (!requestedDirectory) return { ok: false, error: 'Directory parameter is required' };
    const error = refuseDirectory(requestedDirectory);
    if (error) return { ok: false, error };
    if (await checkDirectory(requestedDirectory) === 'unreachable') {
      return { ok: false, error: directoryUnreachableError(requestedDirectory).message };
    }
    try {
      const info = await fsPromises.stat(requestedDirectory);
      if (!info.isDirectory()) return { ok: false, error: 'Specified path is not a directory' };
      return { ok: true, directory: await cache.resolve(requestedDirectory), requestedDirectory };
    } catch (cause) {
      const code = hasProperties(cause) ? cause.code : undefined;
      if (code === 'ENOENT') return { ok: false, error: 'Directory not found', reason: 'not-found', requestedDirectory };
      return { ok: false, error: code === 'EACCES' ? 'Access to directory denied' : 'Failed to validate directory' };
    }
  };
  async function requested(req: API.ProjectDirectoryRequest) {
    let header = req.get?.('x-opencode-directory');
    const encoding = req.get?.('x-opencode-directory-encoding');
    if (header && encoding === 'uri') header = decode(header);
    const query = req.query?.directory;
    let last = null;
    for (const candidate of [header, Array.isArray(query) ? query[0] : query]) {
      if (!candidate) continue;
      const result = await validateDirectoryPath(candidate);
      if (result.ok) return display(result);
      last = empty(result.error);
    }
    return last;
  }
  return {
    resolveDirectoryCandidate, validateDirectoryPath,
    async resolveOptionalProjectDirectory(req) {
      return req.query?.machineOnly === '1' ? empty(null) : await requested(req) ?? empty(null);
    },
    async resolveProjectDirectory(req, { orNoProjectDirectory = false } = {}) {
      if (req.query?.machineOnly === '1') return empty('Select a checkout.');
      const explicit = await requested(req);
      if (explicit) return explicit;
      const read = getReadSettingsFromDiskMigrated ? getReadSettingsFromDiskMigrated() : readSettingsFromDiskMigrated;
      const settings = await read();
      if (isString(settings.lastDirectory) && settings.lastDirectory.trim()) {
        const last = await validateDirectoryPath(settings.lastDirectory);
        if (last.ok) return display(last);
      }
      const projects = sanitizeProjects(settings.projects) ?? [];
      if (!projects.length && orNoProjectDirectory && noProjectDirectory) {
        const fallback = await validateDirectoryPath(noProjectDirectory);
        if (fallback.ok) return display(fallback);
      }
      const id = isString(settings.activeProjectId) ? settings.activeProjectId : '';
      const selected = projects.find(project => project.id === id) ?? projects[0];
      return selected?.path ? display(await validateDirectoryPath(selected.path)) : empty(required);
    },
  };
};
