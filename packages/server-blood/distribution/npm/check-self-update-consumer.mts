import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { registerOpenChamberRoutes } from '@openchamber/web/server/lib/self-update/openchamber-routes.js';
import type { OpenChamberRouteDependencies } from '@openchamber/web/server/lib/self-update/openchamber-routes.js';
import { createReleaseLock } from '@openchamber/web/server/lib/self-update/release-lock.js';
import { openRetainedRelease, releaseTree } from '@openchamber/web/server/lib/self-update/retained-release.js';
import type { RetainedRelease } from '@openchamber/web/server/lib/self-update/retained-release.js';
import { readUpdateShells, shellUpdateError } from '@openchamber/web/server/lib/self-update/shells.js';
import type { UpdateShellSource, UpdateShellState } from '@openchamber/web/server/lib/self-update/shells.js';
import { createSystemdUpdate } from '@openchamber/web/server/lib/self-update/systemd-install.js';

const source: UpdateShellSource = {
  state: { openCodeProcess: null, isOpenCodeReady: false, isRestartingOpenCode: false, isExternalOpenCode: true },
  skipStart: false, buildOpenCodeUrl: () => 'http://127.0.0.1:1/', getOpenCodeAuthHeaders: () => ({}),
};
const state: UpdateShellState = await readUpdateShells(source);
const refusal: { code: string; error: string } | null = shellUpdateError(state);
const release: RetainedRelease = openRetainedRelease('/nowhere/web', 'npm');
const tree: string = releaseTree('/nowhere/web', 'bun');
const held: boolean = createReleaseLock(path.join('/nowhere', 'lock')).acquire.length > 0;
const update = createSystemdUpdate(() => readUpdateShells(source), () => undefined);
const pending: boolean = update.isPending();
const failure: string | null = update.getRestartError();
const start = (serverPid: number): Promise<string> => update.start({
  managerFlags: ['--user'], serviceUnit: 'x.service', serverPid, release, version: '1.0.0', command: 'true', environment: [],
});
type Application = Parameters<typeof registerOpenChamberRoutes>[0];
const register = (app: Application, more: Pick<OpenChamberRouteDependencies, 'fetchFreeZenModels'>) => registerOpenChamberRoutes(app, {
  fs, path, process, server: createServer(), openchamberVersion: '1.0.0', openchamberDataDir: '/nowhere', modelsDevApiUrl: 'http://127.0.0.1:1/',
  modelsMetadataCacheTtl: 0, readUpdateShells: () => readUpdateShells(source), getOpenCodeCompatibility: async () => ({ version: null }),
  gracefulShutdown: async ({ exitProcess }) => { exitProcess.valueOf(); }, isHubCaller: async req => req.headers.authorization === 'x', ...more,
});
// @ts-expect-error The state is one of three words.
shellUpdateError('done');
export { failure, held, pending, refusal, register, start, tree };
