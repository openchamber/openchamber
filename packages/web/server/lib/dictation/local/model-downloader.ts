
import { createReadStream, createWriteStream } from 'fs';
import { createHash } from 'crypto';
import { mkdir, readdir, rename, rm, stat } from 'fs/promises';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { spawn } from 'child_process';

import { getLocalSttModelSpec } from './model-catalog.js';
import {
  getCrispRuntimeAsset,
  getCrispRuntimeDir,
  getCrispRuntimeExecutable,
  isCrispRuntimeInstalled,
} from './crisp-runtime.js';
import type { NodeFetch } from './node-fetch.js';

declare const fetch: NodeFetch;

export type ModelDownloadProgress = (downloadedBytes: number, totalBytes: number | null) => void;

export interface EnsureLocalSttModelOptions {
  modelsDir: string;
  modelId: string;
  onProgress?: ModelDownloadProgress;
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

async function sha256File(filePath: string) {
  return await new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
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
  if (process.platform === 'win32') {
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

async function extractRuntimeArchive(archivePath: string, destDir: string, archive: 'zip' | 'tar.gz') {
  await mkdir(destDir, { recursive: true });
  if (archive === 'zip') {
    const { default: sevenZip } = await import('7zip-bin');
    const decoderPath = sevenZip.path7za.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
    await runArchiveTool(decoderPath, ['x', '-tzip', '-y', '-bso0', '-bsp0', archivePath, `-o${destDir}`], (code, stderr) => {
      const detail = stderr.trim();
      return detail ? `7-Zip exited with code ${code}: ${detail}` : `7-Zip exited with code ${code}`;
    });
    return;
  }
  await runArchiveTool('tar', ['xzf', archivePath, '-C', destDir], describeTarFailure);
}

async function isNonEmptyFile(filePath: string) {
  try {
    const s = await stat(filePath);
    return s.isFile() && s.size > 0;
  } catch {
    return false;
  }
}

async function findFile(dir: string, name: string): Promise<string | null> {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const candidate = path.join(dir, entry.name);
    if (entry.isFile() && entry.name === name) {
      return candidate;
    }
    if (entry.isDirectory()) {
      const found = await findFile(candidate, name);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

export async function ensureCrispRuntime(modelsDir: string) {
  const runtimeDir = getCrispRuntimeDir(modelsDir);
  if (await isCrispRuntimeInstalled(modelsDir)) {
    return runtimeDir;
  }

  const asset = getCrispRuntimeAsset();
  if (!asset) {
    throw new Error(`CrispASR does not provide a build for ${process.platform}-${process.arch}`);
  }

  await rm(runtimeDir, { recursive: true, force: true }).catch(() => undefined);

  const downloadsDir = path.join(modelsDir, '.downloads');
  const archivePath = path.join(downloadsDir, path.basename(new URL(asset.url).pathname));
  if (!(await isNonEmptyFile(archivePath))) {
    await downloadToFile(asset.url, archivePath, undefined);
  }

  const actualSha = await sha256File(archivePath);
  if (actualSha.toLowerCase() !== asset.sha256.toLowerCase()) {
    await rm(archivePath, { force: true }).catch(() => undefined);
    throw new Error('CrispASR runtime archive checksum did not match; the download was discarded. Retry to download it again.');
  }

  const stagingDir = path.join(modelsDir, `.staging-crispasr-${Date.now()}`);
  try {
    await extractRuntimeArchive(archivePath, stagingDir, asset.archive);
    const executable = await findFile(stagingDir, path.basename(getCrispRuntimeExecutable(modelsDir)));
    if (!executable) {
      throw new Error('The CrispASR runtime archive did not contain its executable.');
    }
    await mkdir(path.dirname(runtimeDir), { recursive: true });
    await rename(path.dirname(executable), runtimeDir);
  } catch (error) {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    await rm(archivePath, { force: true }).catch(() => undefined);
    throw error;
  }
  await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
  await rm(archivePath, { force: true }).catch(() => undefined);

  if (!(await isCrispRuntimeInstalled(modelsDir))) {
    throw new Error('CrispASR runtime was extracted but its executable is missing.');
  }
  return runtimeDir;
}

export async function isLocalSttModelFilesInstalled(modelsDir: string, modelId: string) {
  const spec = getLocalSttModelSpec(modelId);
  return hasRequiredFiles(path.join(modelsDir, spec.extractedDir), spec.requiredFiles);
}

export async function isLocalSttModelInstalled(modelsDir: string, modelId: string) {
  if (!(await isLocalSttModelFilesInstalled(modelsDir, modelId))) {
    return false;
  }
  const spec = getLocalSttModelSpec(modelId);
  if (spec.runtime === 'crispasr') {
    return isCrispRuntimeInstalled(modelsDir);
  }
  return true;
}

export async function ensureLocalSttModel({ modelsDir, modelId, onProgress }: EnsureLocalSttModelOptions) {
  const spec = getLocalSttModelSpec(modelId);
  const modelDir = path.join(modelsDir, spec.extractedDir);

  if (!(await hasRequiredFiles(modelDir, spec.requiredFiles))) {
    await rm(modelDir, { recursive: true, force: true }).catch(() => undefined);

    if (spec.directFile) {
      const modelFile = spec.files.model;
      if (modelFile === undefined) {
        throw new Error(`Local model ${modelId} names no model file`);
      }
      await mkdir(modelDir, { recursive: true });
      const target = path.join(modelDir, modelFile);
      await downloadToFile(spec.archiveUrl, target, onProgress);
      if (spec.sha256) {
        const actualSha = await sha256File(target);
        if (actualSha.toLowerCase() !== spec.sha256.toLowerCase()) {
          await rm(modelDir, { recursive: true, force: true }).catch(() => undefined);
          throw new Error('Dictation model checksum did not match; the download was discarded. Retry to download it again.');
        }
      }
    } else {
      const downloadsDir = path.join(modelsDir, '.downloads');
      const archiveFilename = path.basename(new URL(spec.archiveUrl).pathname);
      const archivePath = path.join(downloadsDir, archiveFilename);

      if (!(await isNonEmptyFile(archivePath))) {
        await downloadToFile(spec.archiveUrl, archivePath, onProgress);
      }

      const stagingDir = path.join(modelsDir, `.staging-${spec.extractedDir}-${Date.now()}`);
      try {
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
    }
  }

  if (spec.runtime === 'crispasr') {
    await ensureCrispRuntime(modelsDir);
  }

  return modelDir;
}
