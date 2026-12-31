
import { createHash } from 'crypto';
import { createReadStream, createWriteStream } from 'fs';
import { mkdir, rename, rm, stat } from 'fs/promises';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { execFile, spawn } from 'child_process';
import { promisify } from 'node:util';
import { holosAssets } from './holos-assets.js';
import { speechAssets } from './speech-assets.js';
import { openTtsVectors } from './holos-voices.js';

import { getLocalSttModelSpec } from './model-catalog.js';
import { preparePiperModel } from './piper-model.js';
import type { NodeFetch } from './node-fetch.js';

declare const fetch: NodeFetch;

export function speechDownloadBytes(id: string) {
  const spec = getLocalSttModelSpec(id);
  if (!('backend' in spec || 'bundle' in spec)) return undefined;
  try {
    return speechDownloads(spec).reduce((sum, file) => sum + file.bytes, 0);
  } catch {
    return undefined;
  }
}

function speechDownloads(spec: ReturnType<typeof getLocalSttModelSpec>) {
  const host = `${process.platform}-${process.arch}`;
  const platform = holosAssets[host];
  const files: Record<string, [string, number, string]> = {};
  if ('bundle' in spec) Object.assign(files, speechAssets[spec.bundle]);
  if ('backend' in spec || ('bundle' in spec && spec.bundle !== 'kokoro')) {
    if (!platform) throw new Error('Speech runtime unavailable on this platform');
    const backend = 'backend' in spec ? spec.backend : spec.bundle === 'qwenMlx' ? 'mlx' : 'onnx';
    Object.assign(files, platform, holosAssets[`${host}-${backend}`]);
    if ('backend' in spec) {
      Object.assign(files, holosAssets.common, holosAssets[backend]);
    } else {
      delete files['marisa-trie.whl'];
      if (backend === 'onnx') {
        for (const [key, asset] of Object.entries(holosAssets.onnx ?? {})) {
          if (key.startsWith('dep')) files[key] = asset;
        }
      }
      if (spec.bundle === 'qwenOnnx') {
        const tokenizer = Object.entries(speechAssets.tokenizer).find(([name]) => name === host)?.[1];
        if (!tokenizer) throw new Error('Qwen tokenizer unavailable on this platform');
        files['tokenizers.whl'] = tokenizer;
      }
    }
  }
  return Object.entries(files)
    .map(([name, [url, bytes, sha256]]) => ({ name, url, bytes, sha256 }));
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

export type ModelDownloadProgress = (downloadedBytes: number, totalBytes: number | null) => void;

export interface EnsureLocalSttModelOptions {
  modelsDir: string;
  modelId: string;
  onProgress?: ModelDownloadProgress;
  spec?: ReturnType<typeof getLocalSttModelSpec>;
}

async function hasRequiredFiles(modelDir: string, requiredFiles: string[]) {
  const results = await Promise.all(
    requiredFiles.map(async (rel) => {
      try {
        const s = await stat(path.join(modelDir, rel));
        if (s.isDirectory()) {
          return true;
        }
        return s.isFile() && s.size > 0;
      } catch {
        return false;
      }
    }),
  );
  return results.every(Boolean);
}

async function downloadToFile(url: string, outputPath: string, onProgress: ModelDownloadProgress | undefined) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to download ${url}: ${res.status} ${res.statusText}`);
  }
  if (!res.body) {
    throw new Error(`Failed to download ${url}: missing response body`);
  }

  const totalBytes = Number.parseInt(res.headers.get('content-length') || '', 10) || null;
  let downloadedBytes = 0;

  const tmpPath = `${outputPath}.tmp-${Date.now()}`;
  await mkdir(path.dirname(outputPath), { recursive: true });

  const nodeStream = Readable.fromWeb(res.body);
  if (onProgress) {
    nodeStream.on('data', (chunk: Buffer) => {
      downloadedBytes += chunk.length;
      onProgress(downloadedBytes, totalBytes);
    });
  }

  try {
    await pipeline(nodeStream, createWriteStream(tmpPath));
    await rename(tmpPath, outputPath);
  } catch (error) {
    await rm(tmpPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

export function describeTarFailure(code: number | null, stderr: string) {
  const detail = String(stderr || '').trim();
  if (/bzip2/i.test(detail)) {
    return 'Extracting voice models needs the bzip2 program. Install it (for example: apt-get install bzip2) and try again.';
  }
  const lastLine = detail.split(/\r?\n/).filter(Boolean).pop();
  return lastLine ? `tar exited with code ${code}: ${lastLine}` : `tar exited with code ${code}`;
}

async function runArchiveTool(command: string, args: string[], describeFailure: (code: number | null, stderr: string) => string) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-4096);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(describeFailure(code, stderr)));
      }
    });
  });
}

async function extractTarArchive(archivePath: string, destDir: string) {
  await mkdir(destDir, { recursive: true });

  let tarPath = archivePath;
  if (process.platform === 'win32' && archivePath.endsWith('.bz2')) {
    const { default: sevenZip } = await import('7zip-bin');
    const decoderPath = sevenZip.path7za.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
    await runArchiveTool(decoderPath, ['x', '-tbzip2', '-y', '-bso0', '-bsp0', archivePath, `-o${destDir}`], (code, stderr) => {
      const detail = stderr.trim();
      return detail ? `7-Zip exited with code ${code}: ${detail}` : `7-Zip exited with code ${code}`;
    });
    tarPath = path.join(destDir, path.basename(archivePath, '.bz2'));
  }

  await runArchiveTool('tar', ['xf', tarPath, '-C', destDir], describeTarFailure);
}

async function isNonEmptyFile(filePath: string) {
  try {
    const s = await stat(filePath);
    return s.isFile() && s.size > 0;
  } catch {
    return false;
  }
}

async function sha256Of(filePath: string) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(filePath), hash);
  return hash.digest('hex');
}

export async function isLocalSttModelCurrent(modelsDir: string, modelId: string) {
  const spec = getLocalSttModelSpec(modelId);
  return hasRequiredFiles(path.join(modelsDir, spec.extractedDir), spec.requiredFiles);
}

export async function installedLocalSttModelDir(modelsDir: string, modelId: string) {
  const spec = getLocalSttModelSpec(modelId);
  for (const dir of [spec.extractedDir, ...(spec.replacesDirs ?? [])]) {
    const modelDir = path.join(modelsDir, dir);
    if (await hasRequiredFiles(modelDir, spec.requiredFiles)) {
      return modelDir;
    }
  }
  return null;
}

export async function isLocalSttModelInstalled(modelsDir: string, modelId: string) {
  return (await installedLocalSttModelDir(modelsDir, modelId)) !== null;
}

export async function removeReplacedLocalSttModelDirs(modelsDir: string, modelId: string) {
  const spec = getLocalSttModelSpec(modelId);
  if (!spec.replacesDirs?.length || !(await isLocalSttModelCurrent(modelsDir, modelId))) {
    return;
  }
  for (const dir of spec.replacesDirs) {
    await rm(path.join(modelsDir, dir), { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function ensureLocalSttModel({ modelsDir, modelId, onProgress, spec: providedSpec }: EnsureLocalSttModelOptions) {
  const spec = providedSpec ?? getLocalSttModelSpec(modelId);
  const modelDir = path.join(modelsDir, spec.extractedDir);
  if (await hasRequiredFiles(modelDir, spec.requiredFiles)) {
    return modelDir;
  }

  await rm(modelDir, { recursive: true, force: true }).catch(() => undefined);

  const stagingDir = path.join(modelsDir, `.staging-${spec.extractedDir}-${Date.now()}`);
  if ('filesUrl' in spec || 'backend' in spec || 'bundle' in spec) {
    const downloads = !('filesUrl' in spec)
      ? speechDownloads(spec)
      : spec.requiredFiles.map(name => {
        const file = spec.downloads[name];
        if (!file) throw new Error(`Missing download details for ${name}`);
        return { name, url: spec.filesUrl + name, ...file };
      });
    const total = downloads.reduce((sum, file) => sum + file.bytes, 0);
    let completed = 0;
    try {
      for (const file of downloads) {
        const { name } = file;
        const target = path.join(stagingDir, name);
        await downloadToFile(file.url, target, bytes => onProgress?.(completed + bytes, total));
        if ((await stat(target)).size !== file.bytes || await sha256Of(target) !== file.sha256) {
          throw new Error(`${name} does not match its checksum. Retry the download.`);
        }
        completed += file.bytes;
      }
      if ('backend' in spec || ('bundle' in spec && spec.bundle !== 'kokoro')) {
        await extractTarArchive(path.join(stagingDir, 'python.tar.gz'), stagingDir);
        await rm(path.join(stagingDir, 'python.tar.gz'));
        const python = spec.files.python;
        if (!python) throw new Error('Missing speech runtime');
        await promisify(execFile)(path.join(stagingDir, python), ['-I', '-S', '-c', installRuntime, 'backend' in spec ? openTtsVectors : ''], {
          cwd: stagingDir, windowsHide: true, timeout: 120000,
        });
      }
      if (!await hasRequiredFiles(stagingDir, spec.requiredFiles)) throw new Error('Incomplete speech model installation');
      await rename(stagingDir, modelDir);
    } finally {
      await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    }
    return modelDir;
  }
  if ('piperUrl' in spec) {
    const modelPath = path.join(stagingDir, spec.files.model);
    try {
      const response = await fetch(`${spec.piperUrl}.json`);
      if (!response.ok) throw new Error(`Failed to download ${spec.files.model}.json: ${response.status}`);
      const config = Buffer.from(await response.arrayBuffer());
      if (createHash('sha256').update(config).digest('hex') !== spec.configSha256) {
        throw new Error(`${spec.files.model}.json does not match its checksum. Retry the download.`);
      }
      await downloadToFile(spec.piperUrl, modelPath, onProgress);
      if (await sha256Of(modelPath) !== spec.modelSha256) {
        throw new Error(`${spec.files.model} does not match its checksum. Retry the download.`);
      }
      await preparePiperModel(modelPath, path.join(stagingDir, spec.files.tokens), config);
      await rename(stagingDir, modelDir);
    } finally {
      await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    }
    return modelDir;
  }

  const downloadsDir = path.join(modelsDir, '.downloads');
  const archiveFilename = path.basename(new URL(spec.archiveUrl).pathname);
  const archivePath = path.join(downloadsDir, archiveFilename);

  if (typeof spec.archiveSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(spec.archiveSha256)) {
    throw new Error(`No checksum is configured for ${archiveFilename}; refusing to install it.`);
  }
  if (!(await isNonEmptyFile(archivePath))) {
    await downloadToFile(spec.archiveUrl, archivePath, onProgress);
  }

  try {
    const digest = await sha256Of(archivePath);
    if (digest !== spec.archiveSha256) {
      throw new Error(`Downloaded ${archiveFilename} does not match its checksum. The archive was discarded; retry to re-download.`);
    }
    await extractTarArchive(archivePath, stagingDir);

    const stagedModelDir = path.join(stagingDir, spec.extractedDir);
    if (!(await hasRequiredFiles(stagedModelDir, spec.requiredFiles))) {
      await rm(archivePath, { force: true }).catch(() => undefined);
      throw new Error(
        `Extracted ${archiveFilename}, but required model files are missing or empty. The archive was discarded; retry to re-download.`,
      );
    }

    await rename(stagedModelDir, modelDir);
  } catch (error) {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    await rm(archivePath, { force: true }).catch(() => undefined);
    throw error;
  }
  await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);

  await rm(archivePath, { force: true }).catch(() => undefined);
  await removeReplacedLocalSttModelDirs(modelsDir, modelId);

  return modelDir;
}
