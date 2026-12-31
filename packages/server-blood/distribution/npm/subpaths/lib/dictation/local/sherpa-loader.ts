import { createRequire } from 'node:module';
import { platformRequire } from '../../../platform-require.js';
import { existsSync } from 'node:fs';
import { delimiter, dirname, join, sep } from 'node:path';
import type { SherpaNodeModule } from '../../../../contracts/lib/dictation/local/sherpa-loader.js';
export type { SherpaNodeModule };

const load = platformRequire();
const platformPackage = `sherpa-onnx-${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`;
let engine: SherpaNodeModule | undefined;

function resolvers() {
  try { return [createRequire(load.resolve('sherpa-onnx-node')), load]; } catch { return [load]; }
}

function library() {
  for (const loader of resolvers()) {
    try {
      const base = dirname(loader.resolve(`${platformPackage}/package.json`));
      const unpacked = base.replace(`app.asar${sep}`, `app.asar.unpacked${sep}`);
      return existsSync(unpacked) ? unpacked : base;
    } catch { continue; }
  }
  return null;
}

export function applySherpaLoaderEnv(env: NodeJS.ProcessEnv) {
  const libDir = library();
  const key = new Map([['linux', 'LD_LIBRARY_PATH'], ['darwin', 'DYLD_LIBRARY_PATH'], ['win32', 'PATH']]).get(process.platform);
  if (!libDir || !key) return { key: null, libDir: null };
  const name = Object.keys(env).find(k => k.toLowerCase() === key.toLowerCase()) ?? key;
  const paths = String(env[name] ?? '').split(delimiter).filter(Boolean);
  if (!paths.includes(libDir)) paths.unshift(libDir);
  env[name] = paths.join(delimiter);
  return { key, libDir };
}

export function loadSherpaOnnxNode(): SherpaNodeModule {
  if (engine) return engine;
  const failures: string[] = [];
  function attempt(file: string): SherpaNodeModule | undefined {
    try { return load(file); }
    catch (error) {
      failures.push(`- ${file}: ${error instanceof Error && error.message || String(error)}`);
      return undefined;
    }
  }
  engine = attempt('sherpa-onnx-node');
  if (engine) return engine;
  const { libDir } = applySherpaLoaderEnv(process.env);
  if (libDir) {
    const file = join(libDir, 'sherpa-onnx.node');
    if (existsSync(file)) engine = attempt(file);
    else failures.push(`- ${file}: file not found`);
  } else failures.push(`- ${platformPackage}: platform package not installed`);
  if (engine) return engine;
  throw new Error(`Failed to load sherpa-onnx-node for ${process.platform}-${process.arch}.\nNode ${process.version} (ABI ${process.versions.modules}).\nLoad attempts:\n${failures.join('\n')}`);
}
