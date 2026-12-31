import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { binding } from '../../native.js';
import { OpenChamberControlError, controlErrorFields, type ControlErrorFields } from './error.js';
import type { ExperimentalGenerateImageInput } from '@opencode/client';
import type { ActionContext, ControlInput } from './contracts.js';
import type * as API from '../../../contracts/lib/openchamber-control/generate-image.js';
export type * from '../../../contracts/lib/openchamber-control/generate-image.js';

export const GENERATED_IMAGE_DIRECTORY = path.join(os.tmpdir(), 'opencode', 'generated-images');
const SOURCE_LIMIT = 10 * 1024 * 1024;
const TIMEOUT_MS = 5 * 60 * 1000;
type Files = API.ImageGenerationDependencies['fsPromises'];
type Client = Awaited<ReturnType<API.ImageGenerationDependencies['getClient']>>;
type Result = Awaited<ReturnType<Client['experimental']['generate']['image']>>;
type Failure = typeof OpenChamberControlError;
interface Plan {
  request: ExperimentalGenerateImageInput;
  name: string;
  files: string[];
  requested?: string;
  directory?: string;
}
const planOf = binding<(error: Failure, settings: API.ImageSettings | null, input: ControlInput, paths: typeof path,
  directory: ActionContext['directory']) => Plan>('control.imagePlan');
const mimeOf = binding<(bytes: Buffer) => string | null>('control.imageMime');
const target = binding<(paths: typeof path, plan: Plan, fallback: string, index: number, count: number, mime: string, now: Date) =>
  string>('control.imageTarget');
const fail = binding<(error: Failure, cause: ControlErrorFields | undefined, name: string) => never>('control.imageFailure');
const output = binding<(result: Result, name: string, images: API.GeneratedImages['images']) => API.GeneratedImages>('control.imageOutput');
export const generatedImagePaths = binding<typeof API.generatedImagePaths>('control.imagePaths');

async function readSource(fs: Files, file: string) {
  const refuse = (message: string) => new OpenChamberControlError(message, 400);
  let handle;
  try { handle = await fs.open(file, constants.O_RDONLY); }
  catch (error) {
    const fields = controlErrorFields(error);
    throw refuse(fields?.code === 'ENOENT' ? `Image not found: ${file}` : `Could not read ${file}: ${fields?.message ?? error}`);
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw refuse(`Not a file: ${file}`);
    if (info.size > SOURCE_LIMIT) throw refuse(`${file} is larger than 10 MB`);
    const bytes = await handle.readFile();
    const mime = mimeOf(bytes);
    if (!mime) throw refuse(`${file} is not a PNG, JPEG, GIF or WebP image`);
    return { data: bytes.toString('base64'), mime, name: path.basename(file) };
  } finally { await handle.close(); }
}

export const createImageGenerationAction: typeof API.createImageGenerationAction = ({
  getClient, readSettings, fsPromises: fs, now = () => new Date(), catalogRetryDelaysMs = [500, 1000, 2000, 4000],
}) => async (input, { directory, signal } = {}) => {
  const plan = planOf(OpenChamberControlError, await readSettings().catch(() => null), input, path, directory);
  const images = await Promise.all(plan.files.map(file => readSource(fs, file)));
  const { model, prompt, ...options } = plan.request;
  const request = images.length ? { model, prompt, images, ...options } : plan.request;
  const client = await getClient();
  const deadline = AbortSignal.timeout(TIMEOUT_MS);
  const either = signal ? AbortSignal.any([signal, deadline]) : deadline;
  async function generate() {
    for (let attempt = 0; ; attempt++) {
      try { return await client.experimental.generate.image(request, { signal: either }); }
      catch (error) {
        if (deadline.aborted) throw new OpenChamberControlError(`${plan.name} did not finish within 5 minutes`, 504);
        if (signal?.aborted) throw error;
        const fields = controlErrorFields(error);
        const pause = fields?._tag === 'ModelNotFoundError' ? catalogRetryDelaysMs[attempt] : undefined;
        if (pause === undefined) return fail(OpenChamberControlError, fields, plan.name);
        await delay(pause, undefined, { signal: either });
      }
    }
  }
  const result = await generate();
  const generated = Array.isArray(result?.images) ? result.images : [];
  if (!generated.length) throw new OpenChamberControlError(`${plan.name} returned no image`, 502);
  const at = now();
  const saved: API.GeneratedImages['images'] = [];
  for (const [index, { data, mime }] of generated.entries()) {
    const file = target(path, plan, GENERATED_IMAGE_DIRECTORY, index, generated.length, mime, at);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, Buffer.from(data, 'base64'));
    saved.push({ path: file, mime });
  }
  return output(result, plan.name, saved);
};
