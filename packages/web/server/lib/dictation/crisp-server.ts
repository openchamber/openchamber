import { spawn } from 'child_process';
import type { ChildProcess } from 'child_process';
import { get as httpGet } from 'http';
import { createServer } from 'net';
import path from 'path';
import { setTimeout as delay } from 'timers/promises';

import { getLocalSttModelDir, getLocalSttModelSpec } from './local/model-catalog.js';
import { getCrispRuntimeExecutable } from './local/crisp-runtime.js';
import { ensureLocalSttModel } from './local/model-downloader.js';
import { resolveEngineThreads } from './local/engine-threads.js';

const IDLE_TTL_MS = 5 * 60 * 1000;
const START_TIMEOUT_MS = 120_000;
const HEALTH_INTERVAL_MS = 250;
const LOG_TAIL_CHARS = 4000;

export interface CrispServerLease {
  baseURL: string;
  release: () => void;
}

function appendTail(current: string, chunk: Buffer) {
  return (current + chunk.toString()).slice(-LOG_TAIL_CHARS);
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      // SAFETY: a bound TCP server reports an AddressInfo object, never a string.
      const address = server.address() as { port: number } | null;
      const port = address?.port ?? 0;
      server.close(() => resolve(port));
    });
  });
}

function healthOk(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const request = httpGet(url, (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.on('error', () => resolve(false));
    request.setTimeout(1000, () => {
      request.destroy();
      resolve(false);
    });
  });
}

export class CrispServerManager {
  modelsDir: string;
  child: ChildProcess | null;
  baseURL: string | null;
  modelId: string | null;
  activeLeases: number;
  starting: Promise<void> | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  stderrTail: string;
  stdoutTail: string;

  constructor(modelsDir: string) {
    this.modelsDir = modelsDir;
    this.child = null;
    this.baseURL = null;
    this.modelId = null;
    this.activeLeases = 0;
    this.starting = null;
    this.idleTimer = null;
    this.stderrTail = '';
    this.stdoutTail = '';
  }

  async ensureStarted(modelId: string): Promise<CrispServerLease> {
    if (this.starting) {
      await this.starting;
      return this.lease();
    }
    if (this.child && this.baseURL && this.modelId === modelId) {
      return this.lease();
    }
    if (this.child) {
      if (this.activeLeases > 0) {
        throw new Error('Another local model is still in use');
      }
      await this.stop();
    }
    this.starting = this.start(modelId).finally(() => {
      this.starting = null;
    });
    await this.starting;
    return this.lease();
  }

  async close() {
    await this.stop();
  }

  private lease(): CrispServerLease {
    if (!this.baseURL) {
      throw new Error('CrispASR is not ready');
    }
    this.activeLeases += 1;
    this.clearIdleTimer();
    let released = false;
    return {
      baseURL: this.baseURL,
      release: () => {
        if (released) {
          return;
        }
        released = true;
        this.activeLeases = Math.max(0, this.activeLeases - 1);
        this.scheduleIdleStop();
      },
    };
  }

  private async start(modelId: string): Promise<void> {
    const spec = getLocalSttModelSpec(modelId);
    if (spec.type !== 'parakeet_gguf' || spec.runtime !== 'crispasr') {
      throw new Error(`Local model ${modelId} does not use CrispASR`);
    }
    const modelFile = spec.files.model;
    if (modelFile === undefined) {
      throw new Error(`Local model ${modelId} names no model file`);
    }

    await ensureLocalSttModel({ modelsDir: this.modelsDir, modelId });
    const modelPath = path.join(getLocalSttModelDir(this.modelsDir, modelId), modelFile);
    const executable = getCrispRuntimeExecutable(this.modelsDir);
    const port = await getFreePort();

    this.stderrTail = '';
    this.stdoutTail = '';
    this.modelId = modelId;
    this.baseURL = null;

    const child = spawn(
      executable,
      ['--server', '--backend', 'parakeet', '-m', modelPath, '--host', '127.0.0.1', '--port', String(port), '-t', String(resolveEngineThreads())],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    this.child = child;
    child.stdout?.on('data', (chunk: Buffer) => {
      this.stdoutTail = appendTail(this.stdoutTail, chunk);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      this.stderrTail = appendTail(this.stderrTail, chunk);
    });
    child.once('exit', () => {
      if (this.child === child) {
        this.child = null;
        this.baseURL = null;
        this.modelId = null;
      }
    });

    try {
      await this.waitUntilReady(port, child);
      this.baseURL = `http://127.0.0.1:${port}/v1`;
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  private async waitUntilReady(port: number, child: ChildProcess) {
    const deadline = Date.now() + START_TIMEOUT_MS;
    const healthURL = `http://127.0.0.1:${port}/health`;
    while (Date.now() < deadline) {
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(`CrispASR exited before it became ready. ${this.stderrTail || this.stdoutTail}`.trim());
      }
      if (await healthOk(healthURL)) {
        return;
      }
      await delay(HEALTH_INTERVAL_MS);
    }
    throw new Error(`CrispASR did not become ready in time. ${this.stderrTail || this.stdoutTail}`.trim());
  }

  private scheduleIdleStop() {
    if (this.activeLeases > 0 || !this.child) {
      return;
    }
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      void this.stop();
    }, IDLE_TTL_MS);
    this.idleTimer.unref?.();
  }

  private clearIdleTimer() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private async stop(): Promise<void> {
    this.clearIdleTimer();
    const child = this.child;
    this.child = null;
    this.baseURL = null;
    this.modelId = null;
    this.activeLeases = 0;
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    await new Promise<void>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = () => {
        if (settled) {
          return;
        }
        settled = true;
        if (timer) {
          clearTimeout(timer);
          timer = undefined;
        }
        resolve();
      };
      timer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          child.unref();
        }
        finish();
      }, 2000);
      child.once('exit', finish);
      try {
        child.kill();
      } catch {
        child.unref();
        finish();
      }
    });
  }
}
