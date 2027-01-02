import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import { binding } from '../../../native.js';
import { modelInterpreter } from '../../../model-interpreter.js';
import { platformRequire } from '../../../platform-require.js';
import { holosAssets } from './holos-assets.js';
import { openTtsVectors } from './holos-voices.js';
import { speechAssets } from './speech-assets.js';
import { getLocalSttModelSpec } from './model-catalog.js';
import { preparePiperModel } from './piper-model.js';
import type { NodeFetch } from './node-fetch.js';
import type { EnsureLocalSttModelOptions, ModelDownloadProgress } from '../../../../contracts/lib/dictation/local/model-downloader.js';
export type { EnsureLocalSttModelOptions, ModelDownloadProgress };

declare const fetch: NodeFetch;
const run = promisify(execFile);
type Spec = ReturnType<typeof getLocalSttModelSpec>;
type Assets = Record<string, [string, number, string]>;
const plan = binding<(speech: typeof speechAssets, holos: typeof holosAssets, platform: string, bundle: string, backend: string) => Assets>('speechLocal.assets');
const tarFailure = binding<(code: string, detail: string, bzip: boolean) => string>('speechLocal.tarFailure');
const discard = (path: string) => rm(path, { recursive: true, force: true }).catch(() => undefined);

function files(spec: Spec) {
  if ('filesUrl' in spec) return spec.requiredFiles.map(name => {
    const details = spec.downloads[name];
    if (!details) throw new Error(`Missing download details for ${name}`);
    return { name, url: spec.filesUrl + name, ...details };
  });
  const assets = plan(speechAssets, holosAssets, `${process.platform}-${process.arch}`,
    'bundle' in spec ? spec.bundle : '', 'backend' in spec ? spec.backend : '');
  return Object.entries(assets).map(([name, [url, bytes, sha256]]) => ({ name, url, bytes, sha256 }));
}
export function speechDownloadBytes(id: string) {
  const spec = getLocalSttModelSpec(id);
  if (!('backend' in spec || 'bundle' in spec)) return undefined;
  try { return files(spec).reduce((sum, file) => sum + file.bytes, 0); }
  catch { return undefined; }
}
async function exists(path: string, directory = true) {
  const info = await stat(path).catch(() => null);
  return !!info && ((directory && info.isDirectory()) || (info.isFile() && info.size > 0));
}
async function complete(dir: string, spec: Spec) {
  return (await Promise.all(spec.requiredFiles.map(name => exists(join(dir, name))))).every(Boolean);
}
export async function isLocalSttModelCurrent(root: string, id: string) {
  const spec = getLocalSttModelSpec(id);
  return complete(join(root, spec.extractedDir), spec);
}
export async function installedLocalSttModelDir(root: string, id: string) {
  const spec = getLocalSttModelSpec(id);
  for (const dir of [spec.extractedDir, ...spec.replacesDirs ?? []]) {
    const path = join(root, dir);
    if (await complete(path, spec)) return path;
  }
  return null;
}
export async function isLocalSttModelInstalled(root: string, id: string) {
  return await installedLocalSttModelDir(root, id) !== null;
}
export async function removeReplacedLocalSttModelDirs(root: string, id: string) {
  const { replacesDirs } = getLocalSttModelSpec(id);
  if (replacesDirs?.length && await isLocalSttModelCurrent(root, id)) {
    for (const dir of replacesDirs) await discard(join(root, dir));
  }
}
async function download(url: string, target: string, progress?: ModelDownloadProgress) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to download ${url}: ${response.status} ${response.statusText}`);
  if (!response.body) throw new Error(`Failed to download ${url}: missing response body`);
  const total = Number.parseInt(response.headers.get('content-length') ?? '', 10) || null;
  const temporary = `${target}.tmp-${randomUUID()}`;
  await mkdir(dirname(target), { recursive: true });
  let bytes = 0;
  try {
    await pipeline(Readable.fromWeb(response.body), async function* (stream) {
      for await (const chunk of stream) {
        bytes += chunk.length;
        progress?.(bytes, total);
        yield chunk;
      }
    }, createWriteStream(temporary));
    await rename(temporary, target);
  } finally { await discard(temporary); }
}
async function digest(file: string) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}
export function describeTarFailure(code: number | null, stderr: string) {
  const detail = String(stderr || '').trim();
  return tarFailure(String(code), detail, /bzip2/i.test(detail));
}
function archive(cwd: string, args: string[], tar = false) {
  return new Promise<void>((resolve, reject) => {
    let command = 'tar';
    if (!tar) {
      let sevenZip: { path7za: string };
      try { sevenZip = createRequire(import.meta.url)('7zip-bin'); }
      catch { sevenZip = platformRequire()('7zip-bin'); }
      command = sevenZip.path7za.replace(`app.asar${sep}`, `app.asar.unpacked${sep}`);
    }
    const child = spawn(command, args, { cwd, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let tail = '';
    child.stderr.on('data', chunk => { tail = (tail + String(chunk)).slice(-4096); });
    child.once('error', reject);
    child.once('close', code => {
      if (code === 0) return resolve();
      reject(new Error(tar ? describeTarFailure(code, tail) : `7-Zip exited with code ${code}${tail.trim() ? `: ${tail.trim()}` : ''}`));
    });
  });
}
async function extract(dir: string, source: string) {
  dir = resolve(dir);
  source = resolve(source);
  await mkdir(dir, { recursive: true });
  if (process.platform === 'win32' && source.endsWith('.bz2')) {
    await archive(dir, ['x', '-tbzip2', '-y', '-bso0', '-bsp0', source, `-o${dir}`]);
    source = join(dir, basename(source, '.bz2'));
  }
  await archive(dir, ['xf', source, '-C', dir], true);
}

const installRuntime = `
import base64, pathlib, sys, zipfile
for wheel in pathlib.Path.cwd().glob("*.whl"):
    with zipfile.ZipFile(wheel) as archive:
        archive.extractall("runtime")
    wheel.unlink()
sys.path.insert(0, "runtime")
if not sys.argv[1]:
    sys.exit(0)
import numpy as np
values = np.frombuffer(base64.b64decode(sys.argv[1]), dtype="<f4").reshape(3, 256)
np.savez("voices.npz", names=["tetiana", "mykyta", "oleksa"], values=values)
`;
async function unpackRuntime(dir: string, spec: Spec) {
  const runtime = join(dir, 'python.tar.gz');
  await extract(dir, runtime);
  await rm(runtime);
  if (!spec.files.python) throw new Error('Missing speech runtime');
  await run(modelInterpreter(dir, spec.files.python), ['-I', '-S', '-c', installRuntime, 'backend' in spec ? openTtsVectors : ''],
    { cwd: dir, windowsHide: true, timeout: 120000 });
}

export async function ensureLocalSttModel({ modelsDir, modelId, onProgress }: EnsureLocalSttModelOptions) {
  const spec = getLocalSttModelSpec(modelId);
  const target = join(modelsDir, spec.extractedDir);
  if (await complete(target, spec)) return target;
  await discard(target);
  const staging = join(modelsDir, `.staging-${spec.extractedDir}-${randomUUID()}`);
  const mismatch = (name: string) => new Error(`${name} does not match its checksum. Retry the download.`);
  try {
    if ('archiveUrl' in spec) {
      const name = basename(new URL(spec.archiveUrl).pathname);
      const path = join(modelsDir, '.downloads', name);
      if (!await exists(path, false)) await download(spec.archiveUrl, path, onProgress);
      try {
        if (spec.archiveSha256 && await digest(path) !== spec.archiveSha256) {
          throw new Error(`Downloaded ${name} does not match its checksum. The archive was discarded; retry to re-download.`);
        }
        await extract(staging, path);
        const source = join(staging, spec.extractedDir);
        if (!await complete(source, spec)) {
          throw new Error(`Extracted ${name}, but required model files are missing or empty. The archive was discarded; retry to re-download.`);
        }
        await rename(source, target);
      } finally { await rm(path, { force: true }).catch(() => undefined); }
      await removeReplacedLocalSttModelDirs(modelsDir, modelId);
      return target;
    }
    if ('piperUrl' in spec) {
      const { model, tokens } = spec.files;
      const response = await fetch(`${spec.piperUrl}.json`);
      if (!response.ok) throw new Error(`Failed to download ${model}.json: ${response.status}`);
      const config = Buffer.from(await response.arrayBuffer());
      if (createHash('sha256').update(config).digest('hex') !== spec.configSha256) throw mismatch(`${model}.json`);
      const file = join(staging, model);
      await download(spec.piperUrl, file, onProgress);
      if (await digest(file) !== spec.modelSha256) throw mismatch(model);
      await preparePiperModel(file, join(staging, tokens), config);
    } else {
      const items = files(spec);
      const total = items.reduce((sum, item) => sum + item.bytes, 0);
      let completed = 0;
      for (const item of items) {
        const file = join(staging, item.name);
        await download(item.url, file, bytes => onProgress?.(completed + bytes, total));
        if ((await stat(file)).size !== item.bytes || await digest(file) !== item.sha256) throw mismatch(item.name);
        completed += item.bytes;
      }
      if ('backend' in spec || ('bundle' in spec && spec.bundle !== 'kokoro')) await unpackRuntime(staging, spec);
      if (!await complete(staging, spec)) throw new Error('Incomplete speech model installation');
    }
    await rename(staging, target);
    return target;
  } finally { await discard(staging); }
}
