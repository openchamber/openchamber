import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { OpenChamberControlError } from '../openchamber-control/error.js';
import { registerSatelliteRoutes } from './satellite-routes.js';

const HUB = { hub: 'hub-server-id-0000000000', hubLabel: 'Laptop' };

const createApp = ({ filesBlocked = false, projectRoot = true, checkout = null } = {}) => {
  const satellites = {
    apply: vi.fn(async (_hub, projects) => projects.map((project) => ({ identity: project.identity, directory: null, state: 'cloning', fetchedAt: null, error: null }))),
    checkoutOf: vi.fn(async (directory) => (checkout && directory.startsWith(checkout) ? { root: checkout, defaultBranch: 'main' } : null)),
  };
  const app = express();
  registerSatelliteRoutes(app, {
    satellites,
    hubOf: async (req) => (req.headers.authorization === 'Bearer oc_client_hub' ? HUB : null),
    isFilesBlocked: () => filesBlocked,
    filesBlockedMessage: 'files are off',
    isIgnored: async () => true,
    isProjectRoot: async () => projectRoot,
    startSessionWorktree: async (directory) => {
      if (!checkout || !directory.startsWith(checkout)) return null;
      if (directory.endsWith('/broken')) throw new OpenChamberControlError('The project could not be fetched', 409);
      return '/home/me/worktrees/app/work-1';
    },
  });
  app.post('/api/session', (req, res) => res.json({ body: req.body ?? null, url: req.url, originalUrl: req.originalUrl, header: req.headers['x-opencode-directory'] ?? null, encoding: req.headers['x-opencode-directory-encoding'] ?? null }));
  return { app, satellites };
};

const asHub = (test) => test.set('Authorization', 'Bearer oc_client_hub');

describe('satellite routes on a machine', () => {
  it('take the satellite list only from a hub, and only clone addresses that lead to the named repository', async () => {
    const { app, satellites } = createApp();
    const body = { projects: [{ identity: 'github.com/acme/app', cloneUrl: 'https://github.com/acme/app.git' }] };

    await request(app).put('/api/openchamber/node/satellite/projects').send(body).expect(403);
    const accepted = await asHub(request(app).put('/api/openchamber/node/satellite/projects')).send(body).expect(200);
    expect(accepted.body.satellite).toEqual([{ identity: 'github.com/acme/app', directory: null, state: 'cloning', fetchedAt: null, error: null }]);
    expect(satellites.apply).toHaveBeenCalledWith(HUB.hub, body.projects);

    const refused = await asHub(request(app).put('/api/openchamber/node/satellite/projects'))
      .send({ projects: [{ identity: 'github.com/acme/app', cloneUrl: 'https://evil.example/acme/app' }] }).expect(400);
    expect(refused.body.code).toBe('invalid_clone_url');
  });

  it('refuse project files when the policy forbids them, from anyone but a hub, outside a project, and across machines', async () => {
    const body = { directory: '/work/app', files: [{ path: '.env', content: Buffer.from('A=1').toString('base64') }] };

    expect((await asHub(request(createApp({ filesBlocked: true }).app).post('/api/openchamber/node/projects/files')).send(body).expect(403)).body.code).toBe('enterprise_mode');
    expect((await request(createApp().app).post('/api/openchamber/node/projects/files').send(body).expect(403)).body.code).toBe('hub_only');
    expect((await asHub(request(createApp({ projectRoot: false }).app).post('/api/openchamber/node/projects/files')).send(body).expect(404)).body.code).toBe('project_not_found');
    expect((await asHub(request(createApp().app).post('/api/openchamber/node/projects/files')).send({ ...body, directory: '/nodes/0123456789ab/work/app' }).expect(400)).body.code).toBe('no_transit');
    expect((await asHub(request(createApp().app).post('/api/openchamber/node/projects/files')).send({ ...body, files: [{ path: '../.env', content: '' }] }).expect(400)).body.code).toBe('invalid_path');
  });

  it('start a plain session in the main folder of a satellite project in a new worktree, and pass every other folder through', async () => {
    const { app } = createApp({ checkout: '/home/me/projects/app' });
    const worktree = '/home/me/worktrees/app/work-1';

    const byQuery = await request(app).post('/api/session').query({ directory: '/home/me/projects/app', workspace: 'w' }).send({}).expect(200);
    expect(new URL(byQuery.body.url, 'http://x').searchParams.get('directory')).toBe(worktree);
    expect(new URL(byQuery.body.url, 'http://x').searchParams.get('workspace')).toBe('w');
    expect(new URL(byQuery.body.originalUrl, 'http://x').searchParams.get('directory')).toBe(worktree);
    expect(byQuery.body.body).toEqual({ location: { directory: worktree } });

    const withId = await request(app).post('/api/session').query({ directory: '/home/me/projects/app' }).send({ id: 'ses_draft' }).expect(200);
    expect(withId.body.body).toEqual({ id: 'ses_draft', location: { directory: worktree } });

    const byHeader = await request(app).post('/api/session').set('x-opencode-directory', encodeURIComponent('/home/me/projects/app/src')).set('x-opencode-directory-encoding', 'uri').send({}).expect(200);
    expect(byHeader.body).toMatchObject({ header: encodeURIComponent(worktree), encoding: 'uri' });

    const byBody = await request(app).post('/api/session').query({ directory: '/home/me/elsewhere' }).send({ id: 'ses_draft', title: 'Fix', location: { directory: '/home/me/projects/app', workspace: 'w' } }).expect(200);
    expect(byBody.body.body).toEqual({ id: 'ses_draft', title: 'Fix', location: { directory: worktree, workspace: 'w' } });
    expect(new URL(byBody.body.url, 'http://x').searchParams.get('directory')).toBe(worktree);

    const failed = await request(app).post('/api/session').query({ directory: '/home/me/projects/app/broken' }).send({}).expect(409);
    expect(failed.body).toMatchObject({ error: 'The project could not be fetched', code: 'satellite_worktree_failed' });

    const other = await request(app).post('/api/session').query({ directory: '/home/me/worktrees/app/work-2' }).send({}).expect(200);
    expect(new URL(other.body.url, 'http://x').searchParams.get('directory')).toBe('/home/me/worktrees/app/work-2');
    await request(app).post('/api/session').send({}).expect(200);
  });
});
