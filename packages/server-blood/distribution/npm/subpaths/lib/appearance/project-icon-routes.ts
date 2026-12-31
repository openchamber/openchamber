import { z } from 'zod';
import { binding } from '../../native.js';
import { isMissingFileError } from '../shared/file-errors.js';
import { spawnGit } from '../git-process/index.js';
import type * as API from '../../../contracts/lib/appearance/project-icon-routes.js';
import type { FilesystemFile } from '../fs/search.js';
import type { Query, Request, Response } from '../shared/http-contracts.js';
export type * from '../../../contracts/lib/appearance/project-icon-routes.js';

type Projects = API.ProjectIconProject[];
type Image = API.ProjectIconProject['iconImage'];
type Upload = { error: string; bytes?: undefined } | { error?: undefined; mime: string; bytes: Buffer };
const color = binding<typeof API.injectSvgRootColor>('appearance.svgColor');
const readUpload = binding<(dataUrl?: string) => Upload>('appearance.iconUpload');
const iconFiles = binding<(base: string, mime?: string) => string[]>('appearance.iconFiles');
const mimeOf = binding<(file: string) => string | null>('appearance.iconMime');
const themed = binding<(svg: Buffer, query: Query) => string | null>('appearance.iconTheme');
const pickFavicon = binding<(files: FilesystemFile[]) => FilesystemFile | undefined>('appearance.favicon');
const withIcon = binding<(projects: Projects, id: string, image: Image) => Projects>('appearance.setIcon');
const route = '/api/projects/:projectId/icon';

export const INERT_IMAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
export const injectSvgRootColor: typeof API.injectSvgRootColor = (svg, fill) => color(svg, fill);
const iconRequest = z.object({ dataUrl: z.string().optional().catch(undefined), force: z.literal(true).optional().catch(undefined) }).catch({});

export const registerProjectIconRoutes: typeof API.registerProjectIconRoutes = (app, dependencies) => {
  const { fsPromises: fs, path, crypto, sanitizeProjects, readSettingsFromDiskMigrated, persistSettings, persistResolvedSettings } = dependencies;
  const folder = path.join(dependencies.openchamberDataDir, 'project-icons');
  const search = dependencies.createFsSearchRuntime({
    fsPromises: fs, path, spawn: dependencies.spawn ?? spawnGit, resolveGitBinaryForSpawn: dependencies.resolveGitBinaryForSpawn,
  });
  const filesOf = (id: string, mime?: string) =>
    iconFiles(path.join(folder, `project-${crypto.createHash('sha1').update(id).digest('hex')}`), mime);
  async function find(id: string) {
    const projects = sanitizeProjects((await readSettingsFromDiskMigrated())?.projects) ?? [];
    return { projects, project: projects.find(project => project.id === id) };
  }
  async function removeFiles(id: string, keep?: string) {
    await Promise.all(filesOf(id).filter(file => file !== keep).map(file => fs.unlink(file).catch(error => {
      if (!isMissingFileError(error)) throw error;
    })));
  }
  async function store(id: string, mime: string, bytes: Buffer) {
    const [file] = filesOf(id, mime);
    if (!file) throw new Error(`No icon file for ${mime}`);
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(file, bytes);
    await removeFiles(id, file);
    return Date.now();
  }
  function reply(res: Response, id: string, settings: API.ProjectIconSavedSettings, extra = {}) {
    return res.json({ project: (settings.projects ?? []).find(project => project.id === id) ?? null, settings, ...extra });
  }
  function handler(verb: string, run: (req: Request, res: Response, id: string) => Promise<Response>) {
    return async (req: Request, res: Response) => {
      const id = req.params.projectId?.trim();
      if (!id) return res.status(400).json({ error: 'projectId is required' });
      try {
        return await run(req, res, id);
      } catch (error) {
        console.warn(`Failed to ${verb} project icon:`, error);
        return res.status(500).json({ error: `Failed to ${verb} project icon` });
      }
    };
  }
  const missing = (res: Response) => res.status(404).json({ error: 'Project not found' });

  app.get(route, handler('load', async (req, res, id) => {
    const { project } = await find(id);
    if (!project) return missing(res);
    for (const file of filesOf(id, project.iconImage?.mime)) {
      let data;
      try {
        data = await fs.readFile(file);
      } catch (error) {
        if (isMissingFileError(error)) continue;
        console.warn('Failed to read project icon:', error);
        return res.status(500).json({ error: 'Failed to read project icon' });
      }
      const mime = mimeOf(file) ?? 'application/octet-stream';
      const svg = mime === 'image/svg+xml';
      res.setHeader('Content-Security-Policy', INERT_IMAGE_CSP);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', svg ? `${mime}; charset=utf-8` : mime);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.send((svg ? themed(data, req.query) : null) ?? data);
    }
    return res.status(404).json({ error: 'Project icon not found' });
  }));

  app.put(route, handler('upload', async (req, res, id) => {
    const upload = readUpload(iconRequest.parse(req.body).dataUrl);
    if (upload.error !== undefined) return res.status(400).json({ error: upload.error });
    const { projects, project } = await find(id);
    if (!project) return missing(res);
    const updatedAt = await store(id, upload.mime, upload.bytes);
    return reply(res, id, await persistSettings({ projects: withIcon(projects, id, { mime: upload.mime, updatedAt, source: 'custom' }) }));
  }));

  app.delete(route, handler('remove', async (_req, res, id) => {
    const { projects, project } = await find(id);
    if (!project) return missing(res);
    await removeFiles(id);
    return reply(res, id, await persistSettings({ projects: withIcon(projects, id, null) }));
  }));

  app.post(`${route}/discover`, handler('discover', async (req, res, id) => {
    const { force } = iconRequest.parse(req.body);
    const chosen = (project: API.ProjectIconProject) => project.iconImage?.source === 'custom' && !force;
    const skip = (project: API.ProjectIconProject) => res.json({ project, skipped: true, reason: 'custom-icon-present' });
    const { project } = await find(id);
    if (!project) return missing(res);
    if (chosen(project)) return skip(project);
    const favicon = pickFavicon(await search.searchFilesystemFiles(project.path, {
      limit: 200, query: 'favicon', includeHidden: false, respectGitignore: true,
    }));
    if (!favicon) return res.status(404).json({ error: 'No favicon found in project' });
    const mime = mimeOf(favicon.path);
    if (!mime) return res.status(415).json({ error: 'Unsupported favicon format' });
    const bytes = await fs.readFile(favicon.path);
    if (!bytes.length) return res.status(400).json({ error: 'Discovered icon is empty' });
    if (bytes.length > 5 * 1024 * 1024) return res.status(400).json({ error: 'Discovered icon exceeds size limit (5 MB)' });
    const { project: latest } = await find(id);
    if (!latest) return missing(res);
    if (chosen(latest)) return skip(latest);
    const updatedAt = await store(id, mime, bytes);
    const saved = await persistResolvedSettings(current => {
      const projects = sanitizeProjects(current?.projects) ?? [];
      return projects.some(row => row.id === id) ? { projects: withIcon(projects, id, { mime, updatedAt, source: 'auto' }) } : {};
    });
    return reply(res, id, saved, { discoveredPath: favicon.path });
  }));
};
