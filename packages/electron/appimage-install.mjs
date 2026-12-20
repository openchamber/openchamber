import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const READ_CHUNK_BYTES = 4 * 1024 * 1024;

const sha512 = (file) => {
  const hash = createHash('sha512');
  const buffer = Buffer.allocUnsafe(READ_CHUNK_BYTES);
  const descriptor = fs.openSync(file, 'r');
  try {
    for (;;) {
      const length = fs.readSync(descriptor, buffer, 0, buffer.length, null);
      if (length === 0) return hash.digest('base64');
      hash.update(buffer.subarray(0, length));
    }
  } finally {
    fs.closeSync(descriptor);
  }
};

const flushToDisk = (target) => {
  const descriptor = fs.openSync(target, 'r');
  try {
    fs.fsyncSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
};

const prepare = (file, expectedSha512) => {
  if (sha512(file) !== expectedSha512) throw new Error('The downloaded AppImage is damaged. The installed version stays in place.');
  fs.chmodSync(file, 0o755);
  flushToDisk(file);
};

const replaceAppImage = ({ appImagePath, downloadedFile, expectedSha512 }) => {
  if (!path.isAbsolute(appImagePath ?? '')) throw new Error(`APPIMAGE is not an absolute path: ${appImagePath}`);
  if (!downloadedFile || !expectedSha512) throw new Error('The downloaded AppImage is missing.');
  const installed = fs.realpathSync(appImagePath);

  prepare(downloadedFile, expectedSha512);
  try {
    fs.renameSync(downloadedFile, installed);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    const staged = path.join(path.dirname(installed), `.${path.basename(installed)}.update`);
    try {
      fs.rmSync(staged, { force: true });
      fs.copyFileSync(downloadedFile, staged, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
      prepare(staged, expectedSha512);
      fs.renameSync(staged, installed);
    } catch (stagingError) {
      fs.rmSync(staged, { force: true });
      throw stagingError;
    }
    fs.rmSync(downloadedFile, { force: true });
  }
  return installed;
};

export const makeAppImageInstallAtomic = ({ updater, log, appImagePath = process.env.APPIMAGE }) => {
  updater.doInstall = ({ isForceRunAfter }) => {
    const installed = replaceAppImage({
      appImagePath,
      downloadedFile: updater.installerPath,
      expectedSha512: updater.downloadedUpdateHelper?.downloadedFileInfo?.sha512,
    });
    if (isForceRunAfter) {
      updater.spawnLog(installed, [], { ...process.env, APPIMAGE_SILENT_INSTALL: 'true' })
        .catch((error) => log.error('[electron] failed to start the updated AppImage', error));
    }
    return true;
  };
};
