import { z } from 'zod';
import { binding } from '../../native.js';
import { asNonEmptyString, isString } from '../shared/guards.js';
import { appendInstalledSources, readInstalledSources, removeInstalledSources } from '../skills-catalog/installed-sources.js';
import { listGitIdentitiesForResponse, registerCatalogIdentityRoute } from './catalog-git-identities.js';
import { catalogInstallation, checkedInstallationId, validSkillFolder } from './catalog-installation.js';
import { buildAppliedResponse } from './config-mutation-response.js';
import { skillSwitchRequestSchema } from './config-v2.js';
import { buildSkillListResponse } from './external-skill-switches.js';
import { waitForLocationPlugins } from './location-plugins.js';
import { createOpenCodeSkillReader } from './opencode-skill-read.js';
import { createSkillClientFactory, withSkillBody } from './skill-body.js';
import { retainedSkillSources } from './skill-deletion.js';
import { createSkillListReader } from './skill-list-read.js';
import { setSkillEnabled } from './skill-switch.js';
import { getSkillDirAt, serializeSkillWrite } from './skills.js';
import type { registerSkillRoutes as Register } from '../../../contracts/lib/opencode/skill-routes.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
export type * from '../../../contracts/lib/opencode/skill-routes.js';

type Dependencies = Parameters<typeof Register>[1];
type Sources = ReturnType<Dependencies['getCuratedSkillsSources']>;
type Source = Sources[number] & { gitIdentityId?: string };
type Parsed = ReturnType<Dependencies['parseSkillRepoSource']>;
type Scan = NonNullable<Parameters<Dependencies['scanSkillsRepository']>[0]>;
type Installed = Awaited<ReturnType<Dependencies['installSkillsFromRepository']>>;
type Resolve = NonNullable<Dependencies['resolveSourceControlAccount']>;
type Account = Parameters<Resolve>[0];
type Identity = { ok: true; identity: Scan['identity'] } | { ok: false; error: { kind: string; message: string } };
type Location = NonNullable<Parameters<Dependencies['deleteSkill']>[2]>;
interface Pending { account: Account; endpoint: string }
interface Context { provenance: ReturnType<typeof readInstalledSources>; directory: string | null; installed: Map<string, unknown>; parsed: Parsed }
interface SkillParams { name: string }
interface FileParams extends SkillParams { filePath: string | string[] }
interface Fields { [key: string]: JsonValue | undefined }
type Ports = Dependencies & {
  asNonEmptyString: typeof asNonEmptyString;
  catalogInstallation: typeof catalogInstallation;
  identities: () => ReturnType<typeof listGitIdentitiesForResponse>;
};

const catalogSources = binding<(api: Ports, settings: Awaited<ReturnType<Dependencies['readSettingsFromDisk']>>) => Source[]>('core.skillCatalogSources');
const catalogRepos = binding<(api: Ports, sources: Source[]) => string[]>('core.skillCatalogRepos');
const catalogView = binding<(api: Ports, sources: Source[], metas: Awaited<ReturnType<Dependencies['fetchGitHubRepoMetas']>>) => object[]>('core.skillCatalogView');
const catalogItems = binding<<Items>(api: Ports, source: Source, context: Context, items: Items) => object[]>('core.skillCatalogItems');
const selectIdentity = binding<(api: Ports, id: JsonValue | undefined, source: JsonValue | undefined) => Identity | Pending>('core.skillIdentity');
const accountIdentity = binding<(api: Ports, pending: Pending, account?: Awaited<ReturnType<Resolve>>) => Identity>('core.skillAccount');
const deleteLocation = binding<(api: Ports, query: Request['query']) => Location | null | undefined>('core.skillLocation');
const refusal = binding<<E>(api: Ports, action: string, res: Response, error: E) => void>('core.skillRefusal');
const failure = binding<<E>(action: string, res: Response, error: E) => void>('core.skillFailure');

const scanned = z.custom<{ ok?: unknown; error?: unknown; items?: unknown }>(value => value !== null && value !== undefined);
const posted = z.custom<Fields>(value => value !== null && value !== undefined);
const fields = (req: Pick<Request, 'body'>): Fields => posted.safeParse(req.body).data ?? {};
const invalid = (res: Response, message: string | null) => res.status(400).json({ ok: false, error: { kind: 'invalidSource', message } });

function route<Params>(action: string, run: (req: Request<unknown, Params>, res: Response) => Promise<Response | void>) {
  return async (req: Request<unknown, Params>, res: Response) => {
    try { await run(req, res); } catch (error) { failure(action, res, error); }
  };
}

export const registerSkillRoutes: typeof Register = (app, dependencies) => {
  const { resolveProjectDirectory, resolveOptionalProjectDirectory, readSettingsFromDisk, isUnsafeSkillRelativePath, buildOpenCodeUrl,
    getOpenCodeAuthHeaders, getOpenCodePort, getManagedOpenCodeProcessEnv, getSkillSources, discoverSkills, mergeDiscoveredSkills,
    createSkill, updateSkill, deleteSkill, renameSkill, isManagedSkillPath, readSkillSupportingFile, writeSkillSupportingFile,
    deleteSkillSupportingFile, SKILL_SCOPE, SKILL_DIR, getCacheKey, scanWithCache, parseSkillRepoSource, scanSkillsRepository,
    installSkillsFromRepository, fetchGitHubRepoMetas, getProfiles, resolveSourceControlAccount, credentialResolver } = dependencies;
  const api: Ports = { ...dependencies, asNonEmptyString, catalogInstallation, identities: () => listGitIdentitiesForResponse(getProfiles) };
  const openCodeClient = createSkillClientFactory(getOpenCodeAuthHeaders, buildOpenCodeUrl);
  const readSkillList = createSkillListReader({ discoverSkills, mergeDiscoveredSkills, isManagedSkillPath });
  const openCodeSkills = createOpenCodeSkillReader({ getOpenCodePort, openCodeClient });

  async function identityFor(id: JsonValue | undefined, source: JsonValue | undefined) {
    const selected = selectIdentity(api, id, source);
    return 'account' in selected ? accountIdentity(api, selected, await resolveSourceControlAccount?.(selected.account)) : selected;
  }
  async function skillsDirectory(req: Pick<Request, 'get' | 'query'>) {
    const optional = await resolveOptionalProjectDirectory(req);
    if (optional.error || optional.directory || req.query?.machineOnly === '1') return optional;
    try {
      const fallback = await resolveProjectDirectory(req);
      return fallback.directory ? fallback : optional;
    } catch { return optional; }
  }
  const listed = async (name: string, directory: string | null, req: Pick<Request, 'query'>) =>
    ((await openCodeSkills(directory, req)) ?? []).find(skill => skill.name === name) || null;

  app.get('/api/config/skills', route('list', async (req, res) => {
    const { directory, error } = await skillsDirectory(req);
    if (error) return res.status(400).json({ error });
    const scope = `${req.query.machineOnly === '1' ? 'machine' : 'project'}:${directory ?? ''}`;
    const list = await readSkillList(scope, directory, async () => {
      if (getOpenCodePort()) await waitForLocationPlugins(openCodeClient(directory)).catch(() => false);
      return openCodeSkills(directory, req);
    });
    return res.json({ ...buildSkillListResponse(list.skills, getManagedOpenCodeProcessEnv(), !list.complete), modelSkillIds: list.modelSkillIds });
  }));

  app.put('/api/config/skill-switch', route('switch', async (req, res) => {
    const parsed = skillSwitchRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'id must be a skill id, enabled a boolean and scope user or project' });
    const { id, enabled, scope } = parsed.data;
    const { directory, error } = await skillsDirectory(req);
    if (error || (scope === 'project' && !directory)) return res.status(400).json({ error: error || 'A project skill needs a directory' });
    return res.json(setSkillEnabled({ id, enabled, scope, directory }));
  }));

  app.get('/api/config/skills/catalog', route('catalog', async (req, res) => {
    const { error } = await resolveOptionalProjectDirectory(req);
    if (error) return res.status(400).json({ error });
    const sources = catalogSources(api, await readSettingsFromDisk());
    const metas = await fetchGitHubRepoMetas(catalogRepos(api, sources));
    return res.json({ ok: true, sources: catalogView(api, sources, metas), itemsBySource: {} });
  }));

  registerCatalogIdentityRoute(app, getProfiles);

  app.get('/api/config/skills/catalog/source', route('source', async (req, res) => {
    const { directory, error } = await skillsDirectory(req);
    if (error) return invalid(res, error);
    const { sourceId } = req.query;
    if (!isString(sourceId) || !sourceId) return invalid(res, 'Missing sourceId');
    const refresh = String(req.query.refresh || '').toLowerCase() === 'true';
    const source = catalogSources(api, await readSettingsFromDisk()).find(entry => entry.id === sourceId);
    if (!source) return res.status(404).json({ ok: false, error: { kind: 'invalidSource', message: 'Unknown source' } });
    const skills = mergeDiscoveredSkills((await openCodeSkills(directory, req)) ?? [], await discoverSkills(directory));
    const installed = new Map(skills.map(skill => [skill.name, skill]));
    const parsed = parseSkillRepoSource(source.source);
    if (!parsed.ok) return res.status(400).json({ ok: false, error: parsed.error });
    const key = getCacheKey({
      normalizedRepo: parsed.cloneUrlHttps, ref: parsed.ref,
      subpath: source.defaultSubpath || parsed.effectiveSubpath || '', identityId: source.gitIdentityId || '',
    });
    const selected = await identityFor(source.gitIdentityId, source.source);
    if (!selected.ok) return refusal(api, 'source', res, selected.error);
    const scan = scanned.safeParse(await scanWithCache(key, () => scanSkillsRepository({
      source: source.source, subpath: source.defaultSubpath, defaultSubpath: source.defaultSubpath,
      identity: selected.identity, credentialResolver,
    }), { refresh })).data;
    if (!scan) throw new TypeError('Cannot read catalog scan');
    if (!scan.ok) return refusal(api, 'source', res, scan.error);
    const items = catalogItems(api, source, { provenance: readInstalledSources(), directory, installed, parsed }, scan.items);
    return res.json({ ok: true, items });
  }));

  app.post('/api/config/skills/scan', route('scan', async (req, res) => {
    const { source, subpath, gitIdentityId } = fields(req);
    const selected = await identityFor(gitIdentityId, source);
    if (!selected.ok) return refusal(api, 'scan', res, selected.error);
    const result = await scanSkillsRepository({
      source: isString(source) ? source : undefined, subpath, identity: selected.identity, credentialResolver,
    });
    return result.ok ? res.json({ ok: true, items: result.items }) : refusal(api, 'scan', res, result.error);
  }));

  app.post('/api/config/skills/install', route('install', async (req, res) => {
    const { source, subpath, sourceId, gitIdentityId, scope, targetSource, selections, conflictPolicy, conflictDecisions } = fields(req);
    let workingDirectory: string | null = null;
    if (scope === 'project') {
      const resolved = await resolveOptionalProjectDirectory(req);
      if (!resolved.directory) return invalid(res, resolved.error || 'Project installs require a directory parameter');
      workingDirectory = resolved.directory;
    }
    const selected = await identityFor(gitIdentityId, source);
    if (!selected.ok) return refusal(api, 'install', res, selected.error);
    const decisions: JsonObject | null | undefined = conflictDecisions == null ? conflictDecisions : Object(conflictDecisions);
    const result: Installed = await serializeSkillWrite(() => installSkillsFromRepository({
      source, subpath, identity: selected.identity, credentialResolver, scope, targetSource, workingDirectory, userSkillDir: SKILL_DIR,
      selections: Array.isArray(selections) ? selections.map((item): { skillDir?: JsonValue } => Object(item)) : undefined,
      conflictPolicy, conflictDecisions: decisions,
      recordInstall: entry => appendInstalledSources([{
        ...entry, directory: workingDirectory ?? undefined, sourceId: asNonEmptyString(sourceId) ?? 'direct', sourceRef: source,
      }]),
    }));
    if (!result.ok) return refusal(api, 'install', res, result.error);
    const installed = result.installed || [];
    return res.json({
      ok: true, installed, skipped: result.skipped || [],
      ...(installed.length > 0 ? buildAppliedResponse('Skills installed successfully.') : { requiresReload: false, message: 'No skills were installed' }),
    });
  }));

  app.get<unknown, SkillParams>('/api/config/skills/:name', route('detail', async (req, res) => {
    const { name } = req.params;
    const { directory, error } = await skillsDirectory(req);
    if (error) return res.status(400).json({ error });
    const sources = await getSkillSources(name, directory, await withSkillBody(await listed(name, directory, req), openCodeClient(directory)));
    const { scope, source, exists } = sources.md;
    return res.json({ name, sources, scope, source, exists });
  }));

  const fileRoute = (action: 'read' | 'write' | 'delete') => route<FileParams>(`${action}File`, async (req, res) => {
    const { name } = req.params;
    const file = decodeURIComponent(String(req.params.filePath));
    if (isUnsafeSkillRelativePath(file)) return res.status(400).json({ error: 'Invalid file path' });
    if (action === 'write' && !posted.safeParse(req.body).success) throw new TypeError('Cannot read skill file content');
    const { content } = fields(req);
    const { directory, error } = await skillsDirectory(req);
    if (error) return res.status(400).json({ error });
    const { md: { exists, dir } } = await getSkillSources(name, directory, await listed(name, directory, req));
    if (!exists || !dir) return res.status(404).json({ error: 'Skill not found' });
    if (action === 'read') {
      const text = readSkillSupportingFile(dir, file);
      return text === null ? res.status(404).json({ error: 'File not found' }) : res.json({ path: file, content: text });
    }
    await serializeSkillWrite(async () => {
      if (action === 'write') writeSkillSupportingFile(dir, file, content || '');
      else deleteSkillSupportingFile(dir, file);
    });
    return res.json({ success: true, message: `File ${file} ${action === 'write' ? 'saved' : 'deleted'} successfully` });
  });
  const filePath = '/api/config/skills/:name/files/*filePath';
  app.get<unknown, FileParams>(filePath, fileRoute('read'));

  app.post<unknown, SkillParams>('/api/config/skills/:name', route('create', async (req, res) => {
    const { name } = req.params;
    const input = posted.safeParse(req.body);
    if (!input.success) throw new TypeError('Cannot read skill fields');
    const { scope, source, ...config } = input.data;
    const { directory, error } = await skillsDirectory(req);
    if (error || (scope === SKILL_SCOPE.PROJECT && !directory)) {
      return res.status(400).json({ error: error || 'Project skill creation requires a directory' });
    }
    console.log('[Server] Creating skill:', name);
    console.log('[Server] Scope:', scope, 'Working directory:', directory);
    await createSkill(name, { ...config, source }, directory, scope);
    return res.json(buildAppliedResponse(`Skill ${name} created successfully.`));
  }));

  app.patch<unknown, SkillParams>('/api/config/skills/:name', route('update', async (req, res) => {
    const { name } = req.params;
    const { directory, error } = await skillsDirectory(req);
    if (error) return res.status(400).json({ error });
    const { renameTo, targetPath } = fields(req);
    if (isString(renameTo)) {
      const next = renameTo.trim();
      console.log(`[Server] Renaming skill: ${name} -> ${next}`);
      console.log('[Server] Working directory:', directory);
      await renameSkill(name, next, directory);
      return res.json({ ...buildAppliedResponse(`Skill renamed to ${next} successfully.`), name: next });
    }
    console.log(`[Server] Updating skill: ${name}`);
    console.log('[Server] Working directory:', directory);
    await updateSkill(name, req.body, directory, targetPath);
    return res.json(buildAppliedResponse(`Skill ${name} updated successfully.`));
  }));

  app.put<unknown, FileParams>(filePath, fileRoute('write'));
  app.delete<unknown, FileParams>(filePath, fileRoute('delete'));

  app.delete<unknown, SkillParams>('/api/config/skills/:name', route('delete', async (req, res) => {
    const { name } = req.params;
    if (!validSkillFolder(name)) return res.status(400).json({ error: 'Invalid skill folder name' });
    const { directory, error } = await skillsDirectory(req);
    if (error) return res.status(400).json({ error });
    const location = deleteLocation(api, req.query);
    if (location === null) return res.status(400).json({ error: 'scope must be user or project and source opencode, claude or agents' });
    const id = location?.installationId ?? null;
    await serializeSkillWrite(async () => {
      const folder = location && getSkillDirAt(location, name, directory);
      const keep = retainedSkillSources(location, checkedInstallationId(folder, id?.startsWith('root:') ? null : id), directory);
      deleteSkill(name, directory, location, () => removeInstalledSources(name, undefined, keep));
    });
    return res.json(buildAppliedResponse(`Skill ${name} deleted successfully.`));
  }));
};
