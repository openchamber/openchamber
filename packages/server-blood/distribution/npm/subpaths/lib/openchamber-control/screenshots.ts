import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { stageProjectFile } from '../node-self/project-files-disk.js';
import { isString } from '../shared/guards.js';
import { readToolEnvelope } from './tool-envelope.js';
import type * as API from '../../../contracts/lib/openchamber-control/screenshots.js';
export type * from '../../../contracts/lib/openchamber-control/screenshots.js';

export const SCREENSHOT_DIRECTORY = path.join('.openchamber', 'screenshots');
export const screenshotSlug = binding<typeof API.screenshotSlug>('control.slug');
const nameOf = binding<(slug: string, now: Date, mime: API.ScreenshotRequest['mime']) => string>('control.shotName');
const portable = (file: string) => file.split(path.sep).join('/');

export const writeScreenshot: typeof API.writeScreenshot = async ({
  directory, base64, mime = 'image/jpeg', label, machineSessionDirectory, now = new Date(), fs = fsPromises,
}) => {
  if (!isString(directory) || !directory.trim()) throw new Error('A project directory is required to save a screenshot');
  if (!isString(base64) || !base64) throw new Error('The browser returned no image');
  const file = path.join(SCREENSHOT_DIRECTORY, nameOf(screenshotSlug(label), now, mime));
  const absolutePath = path.join(directory, file);
  const bytes = Buffer.from(base64, 'base64');
  if (machineSessionDirectory === undefined) {
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, bytes);
  } else {
    const root = await fsPromises.realpath(machineSessionDirectory);
    const inside = path.relative(root, await fsPromises.realpath(directory));
    if (path.isAbsolute(inside) || inside.split(path.sep)[0] === '..') throw new Error('The capture must stay inside the session folder');
    const stored = await stageProjectFile(root, portable(path.join(inside, file)), [], bytes, 0o600, false);
    if (stored !== 'written') throw new Error('The capture file already exists');
  }
  return { path: portable(file), absolutePath };
};

const captured = z.object({ path: z.string().trim().min(1) });
export const capturedScreenshotPaths: typeof API.capturedScreenshotPaths = text => {
  const envelope = readToolEnvelope(text);
  const file = envelope?.ok === true && envelope.action === 'browser.capture' ? captured.safeParse(envelope.data).data : undefined;
  return file ? [file.path] : [];
};
