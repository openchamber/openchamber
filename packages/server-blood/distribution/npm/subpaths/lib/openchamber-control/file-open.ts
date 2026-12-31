import fs from 'node:fs/promises';
import path from 'node:path';
import { binding } from '../../native.js';
import { OpenChamberControlError, controlErrorFields } from './error.js';
import type * as API from '../../../contracts/lib/openchamber-control/file-open.js';
export type * from '../../../contracts/lib/openchamber-control/file-open.js';

const resolve = binding<(error: typeof OpenChamberControlError, paths: typeof path, raw: string | null,
  directory: string | null | undefined) => string>('control.openPath');
export const createFileOpenRequester: typeof API.createFileOpenRequester = ({ emit, stat = file => fs.stat(file) }) => ({
  async request({ path: raw, directory = null, sessionId = null }) {
    const file = resolve(OpenChamberControlError, path, raw, directory);
    let info;
    try { info = await stat(file); }
    catch (error) {
      if (controlErrorFields(error)?.code === 'ENOENT') throw new OpenChamberControlError(`File not found: ${file}`, 404);
      throw new OpenChamberControlError(`Cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`, 500);
    }
    if (!info.isFile()) throw new OpenChamberControlError(`Not a file: ${file}`, 400);
    if (emit({ path: file, directory, sessionId }) === 0) {
      throw new OpenChamberControlError('No OpenChamber window is connected to show the file', 503);
    }
    return { path: file, size: info.size, opened: true };
  },
});
