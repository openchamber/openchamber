import type { ProcessEnvironment } from '../environment/variables.js';
import type { ManagedOpenCodeProxy } from './managed-proxy-env.js';

export interface OpenCodeLaunchDiagnostics {
  launchedAt: string;
  sourceBinary: string;
  binary: string;
  args: string[];
  cwd: string;
  hostname: string;
  port: number;
  wrapperType: string | null;
  pathEntryCount: number;
  hasShellEnv: boolean;
  shellEnvKeysCount: number;
  proxy: ManagedOpenCodeProxy;
}

export interface ManagedOpenCodeLaunchSpec {
  binary: string;
  args: string[];
  wrapperType?: string | null;
  env?: ProcessEnvironment;
  nodeVersion?: string | null;
}

