import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { TestProject } from 'vitest/node';

const prefix = 'openchamber-web-tests-';
const ownedName = /^openchamber-web-tests-([1-9]\d*)-[A-Za-z0-9]{6}$/;
const suiteName = /^suite-([1-9]\d*)-[A-Za-z0-9]{6}$/;

function ownerExited(pid: number) {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'ESRCH';
  }
}

function remove(root: string) {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

function workersExited(root: string) {
  return fs.readdirSync(root, { withFileTypes: true }).every((entry) => {
    const match = suiteName.exec(entry.name);
    return !match || !entry.isDirectory() || ownerExited(Number(match[1]));
  });
}

function removeFinishedSuites(root: string) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const match = suiteName.exec(entry.name);
    if (match && entry.isDirectory() && ownerExited(Number(match[1]))) {
      remove(path.join(root, entry.name));
    }
  }
}

function sweep(parent: string) {
  const uid = process.getuid?.();
  for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
    const match = ownedName.exec(entry.name);
    if (!match || !entry.isDirectory() || !ownerExited(Number(match[1]))) continue;
    const root = path.join(parent, entry.name);
    try {
      const info = fs.lstatSync(root);
      if (info.isDirectory() && (uid === undefined || uid === info.uid) && workersExited(root)) remove(root);
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        console.warn(`Could not remove stale web test directory ${entry.name}: ${String(error)}`);
      }
    }
  }
}

export default function setup(project: TestProject) {
  const parent = os.tmpdir();
  sweep(parent);

  const root = fs.mkdtempSync(path.join(parent, `${prefix}${process.pid}-`));
  try {
    project.provide('webTestTemporaryDirectory', root);
    project.onTestsRerun(() => removeFinishedSuites(root));
  } catch (error) {
    remove(root);
    throw error;
  }
  return () => {
    if (workersExited(root)) remove(root);
  };
}

declare module 'vitest' {
  interface ProvidedContext {
    webTestTemporaryDirectory: string;
  }
}
