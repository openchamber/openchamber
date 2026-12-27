import { EventEmitter, once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

import { createEnvironmentStore } from '../environment/store.js';
import { registerOpenChamberControlRoutes } from './routes.js';
import { createSavedSecrets, createSecretFiles, createSecretRequests } from './secret-request.js';
import { createSecretLeases } from './secret-run.js';

export const createSecretStand = async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-secret-route-'));
  const waiting = new EventEmitter();
  const store = createEnvironmentStore({ filePath: path.join(directory, 'environment.json'), savesSecrets: true });
  const requests = createSecretRequests({
    isEnabled: async () => true,
    files: createSecretFiles({ directory: path.join(directory, 'secrets') }),
    onWaitChange: (change) => waiting.emit(change.type),
    leases: createSecretLeases(),
    saved: createSavedSecrets({ store, projectIdFor: async () => 'path_app' }),
  });
  const app = express();
  registerOpenChamberControlRoutes(app, { controlService: { answerSecret: requests.answer, secretFields: requests.fields, forgetSavedSecret: requests.forgetSaved } });
  return { app, requests, store, directory, waitForCard: () => once(waiting, 'waiting') };
};
