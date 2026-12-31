import express from 'express';
import { z } from 'zod';
import { NODE_SELF_ROUTE } from '../../node-routes.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { MACHINE_FILE_KEY_ROUTE, machineFileKeyProof, openMachineFilePayload, PROJECT_FILES_SEAL_PURPOSE,
  SEALED_PROJECT_FILES_ROUTE } from './file-seal.js';
import { NON_REPLACING_PROJECT_FILES_ROUTE, ProjectFilesError, projectFilesSchema, writeProjectFiles } from './project-files.js';
import { isAcceptedCloneUrl, MAX_SATELLITE_PROJECTS, satelliteProjectSchema } from './satellite.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { HubCaller } from '../../../contracts/lib/node-self/routes.js';
import type * as API from '../../../contracts/lib/node-self/satellite-routes.js';

const wanted = z.object({ projects: z.array(satelliteProjectSchema).max(MAX_SATELLITE_PROJECTS) });
const envelope = z.object({ sealed: z.string().min(1) }).strict();
const session = z.looseObject({ location: z.looseObject({}).optional() });
const named = z.object({ location: z.object({ directory: z.string().min(1) }) });
const text = z.string().min(1);
const header = 'x-opencode-directory';
const encoding = `${header}-encoding`;

function requested(req: Request) {
  const direct = named.safeParse(req.body).data?.location.directory ?? text.safeParse(req.query.directory).data;
  if (direct) return direct;
  const raw = req.get(header);
  if (!raw || req.get(encoding) !== 'uri') return raw;
  try { return decodeURIComponent(raw); } catch { return undefined; }
}
function redirect(req: Request, directory: string) {
  const body = session.safeParse(req.body).data;
  req.body = { ...body, location: { ...body?.location, directory } };
  const move = (raw: string) => {
    const url = new URL(raw, 'http://local');
    url.searchParams.set('directory', directory);
    return url.pathname + url.search;
  };
  const queried = new URL(req.url, 'http://local').searchParams.has('directory');
  if (queried) {
    req.url = move(req.url);
    req.originalUrl = move(req.originalUrl || req.url);
  }
  if (!queried || req.get(header)) Object.assign(req.headers, { [header]: encodeURIComponent(directory), [encoding]: 'uri' });
}
async function open({ body }: Pick<Request, 'body'>, readIdentity: Parameters<typeof API.registerSatelliteRoutes>[1]['getRelayIdentity']) {
  const unreadable = () => new ProjectFilesError('invalid_sealed_files', 'The sealed files could not be read');
  const { data } = envelope.safeParse(body);
  if (!data) throw unreadable();
  const identity = await readIdentity();
  return openMachineFilePayload(identity, data.sealed, PROJECT_FILES_SEAL_PURPOSE).catch(() => { throw unreadable(); });
}

export const registerSatelliteRoutes: typeof API.registerSatelliteRoutes = (app, {
  satellites, git, hubOf, isIgnored, isProjectRoot, isFilesBlocked, filesBlockedMessage, startSessionWorktree, getRelayIdentity,
}) => {
  const hub = (run: (req: Request, res: Response, caller: HubCaller) => Promise<void | Response>) => async (req: Request, res: Response) => {
    try {
      const caller = await hubOf(req);
      res.setHeader('Cache-Control', 'no-store');
      if (caller) await run(req, res, caller);
      else res.status(403).json({ error: 'Only another OpenChamber that added this one as a machine may do this', code: 'hub_only' });
    } catch (error) {
      const { message } = error instanceof Error ? error : { message: '' };
      if (error instanceof ProjectFilesError) return res.status(error.statusCode).json({ error: message, code: error.code });
      if (error instanceof OpenChamberControlError && error.code === 'enterprise_mode') {
        return res.status(403).json({ error: message, code: error.code });
      }
      res.status(500).json({ error: message || 'The request could not be answered' });
    }
  };
  app.put(`${NODE_SELF_ROUTE}/satellite/projects`, express.json({ limit: '256kb' }), hub(async (req, res, caller) => {
    const projects = wanted.safeParse(req.body).data?.projects;
    if (!projects) return res.status(400).json({ error: 'Name each project by its repository identity and clone address', code: 'invalid_request' });
    const wrong = projects.find(project => !isAcceptedCloneUrl(project));
    if (wrong) return res.status(400).json({
      error: `The clone address of ${wrong.identity} does not lead to that repository`, code: 'invalid_clone_url',
    });
    res.json({ satellite: await satellites.apply(caller.hub, projects) });
  }));
  app.get(MACHINE_FILE_KEY_ROUTE, hub(async (_, res) => res.json(machineFileKeyProof(await getRelayIdentity()))));
  const receive = (sealed: boolean) => hub(async (req, res) => {
    if (isFilesBlocked()) return res.status(403).json({ error: filesBlockedMessage, code: 'enterprise_mode' });
    const input = projectFilesSchema.safeParse(sealed ? await open(req, getRelayIdentity) : req.body).data;
    if (!input) return res.status(400).json({
      error: 'Name the project folder and the files, each with a relative path and base64 content', code: 'invalid_request',
    });
    if (/^[/\\]+(?:nodes|spaces)(?:[/\\]|$)/i.test(input.directory)) {
      return res.status(400).json({ error: "A hub writes only into this machine's own projects", code: 'no_transit' });
    }
    if (!await isProjectRoot(input.directory)) {
      return res.status(404).json({ error: 'That folder is not a project on this machine', code: 'project_not_found' });
    }
    res.json(await writeProjectFiles(input, { git, isIgnored }));
  });
  app.post([`${NODE_SELF_ROUTE}/projects/files`, NON_REPLACING_PROJECT_FILES_ROUTE], express.json({ limit: '12mb' }), receive(false));
  app.post(SEALED_PROJECT_FILES_ROUTE, express.json({ limit: '16mb' }), receive(true));
  app.post('/api/session', express.json({ limit: '64kb' }), async (req, res, next) => {
    const directory = requested(req);
    if (directory) {
      try {
        const worktree = await startSessionWorktree(directory);
        if (worktree) redirect(req, worktree);
      } catch (error) {
        const status = error instanceof OpenChamberControlError ? Number(error.statusCode) || 500 : 500;
        const message = error instanceof Error && error.message;
        return res.status(status).json({ error: message || 'The new worktree could not be made', code: 'satellite_worktree_failed' });
      }
    }
    next();
  });
};
