import express from 'express';
import { z } from 'zod';

import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { Application, Request, Response } from '../shared/http-contracts.js';
import { ProjectFilesError, projectFilesSchema, writeProjectFiles } from './project-files.js';
import type { HubCaller } from './routes.js';
import { NODE_SELF_ROUTE } from './routes.js';
import { MAX_SATELLITE_PROJECTS, isAcceptedCloneUrl, satelliteProjectSchema } from './satellite.js';
import type { Satellites } from './satellite.js';
import type { runGitCommand } from '../git/service.js';

const projectsSchema = z.object({ projects: z.array(satelliteProjectSchema).max(MAX_SATELLITE_PROJECTS) });
const TRANSIT_DIRECTORY = /^[/\\]+(?:nodes|spaces)(?:[/\\]|$)/i;

const withDirectory = (url: string, directory: string) => {
  const parsed = new URL(url, 'http://local');
  parsed.searchParams.set('directory', directory);
  return `${parsed.pathname}${parsed.search}`;
};

const createLocationSchema = z.object({ location: z.object({ directory: z.string().min(1) }).passthrough() }).passthrough();

const pointRequestAt = (req: Request, worktree: string, inBody: boolean) => {
  const body = createLocationSchema.safeParse(req.body);
  if (inBody && body.success) req.body = { ...body.data, location: { ...body.data.location, directory: worktree } };
  if (new URL(req.url, 'http://local').searchParams.has('directory')) {
    req.url = withDirectory(req.url, worktree);
    req.originalUrl = withDirectory(req.originalUrl || req.url, worktree);
  }
  if (req.get('x-opencode-directory') || !new URL(req.url, 'http://local').searchParams.has('directory')) {
    req.headers['x-opencode-directory'] = encodeURIComponent(worktree);
    req.headers['x-opencode-directory-encoding'] = 'uri';
  }
};

const directoryOfRequest = (req: Request) => {
  const query = z.string().min(1).safeParse(req.query.directory);
  if (query.success) return query.data;
  const header = req.get('x-opencode-directory');
  if (!header) return null;
  try {
    return req.get('x-opencode-directory-encoding') === 'uri' ? decodeURIComponent(header) : header;
  } catch {
    return null;
  }
};

export function registerSatelliteRoutes(app: Application, { satellites, hubOf, isFilesBlocked, filesBlockedMessage, isIgnored, isProjectRoot, git, startSessionWorktree }: {
  satellites: Satellites;
  hubOf: (req: Request) => Promise<HubCaller | null>;
  isFilesBlocked: () => boolean;
  filesBlockedMessage: string;
  isIgnored: (root: string, relative: string) => Promise<boolean>;
  isProjectRoot: (directory: string) => Promise<boolean>;
  git: typeof runGitCommand;
  startSessionWorktree: (directory: string) => Promise<string | null>;
}) {
  const asHub = (req: Request, res: Response, work: (caller: HubCaller) => Promise<void>) => {
    void hubOf(req).then(async (caller) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!caller) {
        res.status(403).json({ error: 'Only another OpenChamber that added this one as a machine may do this', code: 'hub_only' });
        return;
      }
      await work(caller);
    }).catch((error: Error) => {
      if (error instanceof ProjectFilesError) res.status(error.statusCode).json({ error: error.message, code: error.code });
      else if (error instanceof OpenChamberControlError && error.code === 'enterprise_mode') res.status(403).json({ error: error.message, code: error.code });
      else res.status(500).json({ error: error.message || 'The request could not be answered' });
    });
  };

  app.put(`${NODE_SELF_ROUTE}/satellite/projects`, express.json({ limit: '256kb' }), (req, res) => asHub(req, res, async ({ hub }) => {
    const parsed = projectsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Name each project by its repository identity and clone address', code: 'invalid_request' });
      return;
    }
    const refused = parsed.data.projects.find((project) => !isAcceptedCloneUrl(project));
    if (refused) {
      res.status(400).json({ error: `The clone address of ${refused.identity} does not lead to that repository`, code: 'invalid_clone_url' });
      return;
    }
    res.json({ satellite: await satellites.apply(hub, parsed.data.projects) });
  }));

  app.post(`${NODE_SELF_ROUTE}/projects/files`, express.json({ limit: '12mb' }), (req, res) => asHub(req, res, async () => {
    if (isFilesBlocked()) {
      res.status(403).json({ error: filesBlockedMessage, code: 'enterprise_mode' });
      return;
    }
    const parsed = projectFilesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Name the project folder and the files, each with a relative path and base64 content', code: 'invalid_request' });
      return;
    }
    if (TRANSIT_DIRECTORY.test(parsed.data.directory)) {
      res.status(400).json({ error: 'A hub writes only into this machine\'s own projects', code: 'no_transit' });
      return;
    }
    if (!await isProjectRoot(parsed.data.directory)) {
      res.status(404).json({ error: 'That folder is not a project on this machine', code: 'project_not_found' });
      return;
    }
    res.json(await writeProjectFiles(parsed.data, {
      isIgnored,
      git,
      checkPolicy: () => {
        if (isFilesBlocked()) throw new ProjectFilesError('enterprise_mode', filesBlockedMessage, 403);
      },
    }));
  }));

  app.post('/api/session', express.json({ limit: '64kb' }), (req, res, next) => {
    const named = createLocationSchema.safeParse(req.body).data?.location.directory ?? null;
    const directory = named ?? directoryOfRequest(req);
    if (!directory) {
      next();
      return;
    }
    void startSessionWorktree(directory).then((worktree) => {
      if (worktree) pointRequestAt(req, worktree, named !== null);
      next();
    }, (error: Error) => {
      const statusCode = error instanceof OpenChamberControlError ? Number(error.statusCode) || 500 : 500;
      res.status(statusCode).json({ error: error.message || 'The new worktree could not be made', code: 'satellite_worktree_failed' });
    });
  });
}
