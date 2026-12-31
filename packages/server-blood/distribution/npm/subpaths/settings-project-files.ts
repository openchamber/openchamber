import type { Dirent } from 'node:fs';
import { z } from 'zod';
import { binding } from './native.js';
import { createProjectIdFromPath, projectConfigFileStemOf } from './lib/projects/project-id.js';
import { isMissingFileError } from './lib/shared/file-errors.js';
import { parseJsonFileText } from './lib/shared/json-values.js';
import { isString } from './lib/shared/object-guards.js';
import type { SettingsRuntimeDependencies } from '../contracts/lib/settings/settings-runtime.js';
import type { SettingsDocument } from '../contracts/lib/settings/settings-helpers.js';
import type { SettingsProject } from '../contracts/lib/settings/settings-normalization-runtime.js';

type Options = Pick<SettingsRuntimeDependencies, 'fsPromises' | 'path' | 'crypto' | 'sanitizeProjects'> & { root: string };
type Orphan = { id: string; file: string; doc: SettingsDocument };
const mergeFile = binding<(path: Options['path'], older: SettingsDocument | null, newer: SettingsDocument | null,
  from: string, to: string, project: string) => SettingsDocument>('settings.projectFile');
const mergeNotes = binding<(older: SettingsDocument, newer: SettingsDocument) => SettingsDocument>('settings.projectNotes');
const orphanIds = binding<(names: string[], projects: SettingsProject[]) => string[]>('settings.orphanFiles');
const isUsed = binding<(doc: SettingsDocument) => boolean>('settings.orphanUsed');
const mentionedFiles = binding<(doc: SettingsDocument) => string[]>('settings.orphanPaths');
const mentionsFolder = binding<(doc: SettingsDocument, path: string) => boolean>('settings.orphanNames');
const iconExtensions = ['png', 'jpg', 'svg', 'webp', 'ico'];
const document = z.looseObject({}).nullable().catch(null);
const absentFolder = z.object({ code: z.enum(['ENOENT', 'ENAMETOOLONG']) });

export function createProjectFiles({ fsPromises: fs, path, crypto, sanitizeProjects, root }: Options) {
  const folder = path.join(root, 'projects');
  const icons = path.join(root, 'project-icons');
  let recovered = false;

  const exists = (file: string) => fs.access(file).then(() => true, () => false);
  async function read(file: string): Promise<SettingsDocument | null> {
    try {
      return document.parse(parseJsonFileText(await fs.readFile(file, 'utf8')));
    } catch (error) {
      if (isMissingFileError(error)) return null;
      throw error;
    }
  }
  async function write(file: string, doc: SettingsDocument) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(doc, null, 2), 'utf8');
  }

  async function moveFolder(from: string, to: string) {
    try {
      const entries = await fs.readdir(from, { withFileTypes: true });
      await fs.mkdir(to, { recursive: true });
      for (const entry of entries) {
        const source = path.join(from, entry.name);
        const target = path.join(to, entry.name);
        if (entry.isDirectory()) await moveFolder(source, target);
        else if (!await exists(target)) await fs.rename(source, target);
      }
      await fs.rm(from, { recursive: true, force: true });
    } catch (error) {
      if (!isMissingFileError(error)) throw error;
    }
  }

  async function moveNotes(from: string, to: string) {
    const source = path.join(from, 'context.json');
    const target = path.join(to, 'context.json');
    const [older, newer] = await Promise.all([source, target].map(file => read(file).catch(() => null)));
    if (!older || !newer) return;
    await write(target, mergeNotes(older, newer));
    await fs.rm(source, { force: true });
  }

  async function moveIcons(from: string, to: string) {
    const base = (id: string) => path.join(icons, `project-${crypto.createHash('sha1').update(id).digest('hex')}`);
    await fs.mkdir(icons, { recursive: true });
    for (const extension of iconExtensions) {
      const source = `${base(from)}.${extension}`;
      try {
        await fs.access(source);
      } catch (error) {
        if (isMissingFileError(error)) continue;
        throw error;
      }
      const target = `${base(to)}.${extension}`;
      if (await exists(target)) await fs.rm(source, { force: true });
      else await fs.rename(source, target);
    }
  }

  async function moveProject(from: string, to: string, project: string) {
    const [source, target] = [path.join(folder, projectConfigFileStemOf(from)), path.join(folder, projectConfigFileStemOf(to))];
    const [older, newer] = await Promise.all([read(`${source}.json`), read(`${target}.json`)]);
    if (older || newer) await write(`${target}.json`, mergeFile(path, older, newer, source, target, project));
    await moveNotes(source, target);
    await moveFolder(source, target);
    await fs.rm(`${source}.json`, { force: true });
    await moveIcons(from, to);
  }

  async function shortenFolder(id: string) {
    const stem = projectConfigFileStemOf(id);
    if (stem === id) return;
    const source = path.join(folder, id);
    try {
      await fs.stat(source);
    } catch (error) {
      if (absentFolder.safeParse(error).success) return;
      throw error;
    }
    await moveNotes(source, path.join(folder, stem));
    await moveFolder(source, path.join(folder, stem));
  }

  async function owns(project: SettingsProject, { doc }: Orphan) {
    if (!project.path.trim()) return false;
    for (const file of mentionedFiles(doc)) if (await exists(path.join(project.path, file))) return true;
    return mentionsFolder(doc, project.path);
  }

  async function recoverOrphans(projects: SettingsProject[]) {
    let entries: Dirent[];
    try {
      entries = await fs.readdir(folder, { withFileTypes: true });
    } catch (error) {
      if (isMissingFileError(error)) return;
      throw error;
    }
    const ids = orphanIds(entries.filter(entry => entry.isFile()).map(entry => entry.name), projects);
    if (!ids.length) return;
    console.warn(`[projects] Found ${ids.length} orphan project config(s) without projectPath.`);
    const orphans: Orphan[] = [];
    for (const id of ids) {
      const file = path.join(folder, `${id}.json`);
      const doc = await read(file);
      if (doc && isUsed(doc)) orphans.push({ id, file, doc });
    }
    const matches: { orphan: Orphan; project: SettingsProject }[] = [];
    const unmatched: string[] = [];
    for (const orphan of orphans) {
      const owners: SettingsProject[] = [];
      for (const project of projects) if (await owns(project, orphan)) owners.push(project);
      const [project] = owners;
      if (project && owners.length === 1) matches.push({ orphan, project });
      else unmatched.push(orphan.id);
    }
    for (const { orphan, project } of matches) {
      const source = path.join(folder, orphan.id);
      const target = path.join(folder, projectConfigFileStemOf(project.id));
      await write(`${target}.json`, mergeFile(path, orphan.doc, await read(`${target}.json`), source, target, project.path));
      await moveFolder(source, target);
      await fs.rm(orphan.file, { force: true });
      console.log(`[projects] Recovered orphan ${orphan.id} -> ${project.id} (${project.path})`);
    }
    if (unmatched.length) {
      console.warn(`[projects] ${unmatched.length} orphan project file(s) could not be auto-matched: ${unmatched.join(', ')}`);
    }
  }

  return async function stabilizeIds(settings: SettingsDocument) {
    const projects = sanitizeProjects(settings.projects) ?? [];
    if (!projects.length) return { settings, changed: false };
    const renamed = new Map<unknown, string>();
    const next: SettingsProject[] = [];
    let changed = false;
    for (const project of projects) {
      const id = createProjectIdFromPath(project.path) || project.id;
      renamed.set(project.id, id);
      if (id !== project.id) {
        changed = true;
        await moveProject(project.id, id, project.path);
      }
      await shortenFolder(id);
      next.push({ ...project, id });
    }
    if (!recovered) {
      recovered = true;
      try {
        await recoverOrphans(next);
      } catch (error) {
        console.warn('[projects] Orphan recovery failed, continuing startup:', error);
      }
    }
    if (!changed) return { settings, changed };
    const active = isString(settings.activeProjectId) ? settings.activeProjectId : '';
    const activeProjectId = renamed.get(active) || active || next[0]?.id;
    return { settings: { ...settings, projects: next, ...(activeProjectId && { activeProjectId }) }, changed };
  };
}
