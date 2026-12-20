import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, inject } from 'vitest';

const runTemp = inject('webTestTemporaryDirectory');
const temp = fs.mkdtempSync(path.join(runTemp, `suite-${process.pid}-`));
const tempKeys = process.platform === 'win32' ? ['TMPDIR', 'TMP', 'TEMP'] : ['TMPDIR'];
const previousTemp = tempKeys.map((key) => process.env[key]);
for (const key of tempKeys) process.env[key] = temp;

// Every test file starts with its own empty OpenChamber data directory. The
// server modules resolve `OPENCHAMBER_DATA_DIR` when they load and fall back
// to ~/.config/openchamber, so a file that imports one before choosing a
// directory read the developer's real settings and wrote their auth store
// (it rewrote a real source-control-auth.json once). Suites that need a
// specific directory still set their own.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-test-data-'));
process.env.OPENCHAMBER_DATA_DIR = dataDir;

afterAll(() => {
  tempKeys.forEach((key, index) => {
    const value = previousTemp[index];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  });
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
