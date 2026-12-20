export const MANAGED_CONFIG_FILE_NAME = 'opencode.managed.json';

export interface InstanceDirDependencies {
  fsPromises: Pick<typeof import('node:fs/promises'), 'readdir' | 'rm' | 'mkdir'>;
  path: Pick<typeof import('node:path'), 'join'>;
  dataDir: string;
  pid?: number;
  instanceId?: string;
  isPidAlive?: (pid: number) => boolean;
  getProtectedIds?: () => Promise<Set<string>>;
}

const hasCode = (error: unknown): error is { code?: unknown } => error != null;
export const isManagedInstanceId = (value: unknown): value is string => typeof value === 'string'
  && /^\d+(?:-[a-f0-9-]{36})?$/.test(value);

export const prepareInstanceDir = async ({
  fsPromises,
  path,
  dataDir,
  pid = process.pid,
  instanceId = String(pid),
  isPidAlive = isProcessAlive,
  getProtectedIds,
}: InstanceDirDependencies) => {
  const instancesDir = path.join(dataDir, 'run', 'instances');
  const ownDir = path.join(instancesDir, instanceId);
  const entries = await fsPromises.readdir(instancesDir).catch(() => []);
  const abandoned = entries.filter((name) => isManagedInstanceId(name) && name !== instanceId && !isPidAlive(Number.parseInt(name, 10)));
  const protectedIds = abandoned.length ? await getProtectedIds?.() : undefined;
  await Promise.all(abandoned.filter((name) => !protectedIds?.has(name)).map((name) => fsPromises.rm(path.join(instancesDir, name), { recursive: true, force: true }).catch(() => {})));
  await fsPromises.mkdir(ownDir, { recursive: true, mode: 0o700 });
  return ownDir;
};

const isProcessAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return hasCode(error) && error.code === 'EPERM';
  }
};
