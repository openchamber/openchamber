import { existsSync } from 'node:fs';
import os from 'node:os';
import { basename, join } from 'node:path';
import { binding } from '../../../native.js';
import { SpaceError } from '../errors.js';
import { pause } from './docker-engine.js';
import type { DockerCheck, DockerSetupJob, createDockerSetup as Create } from '../../../../contracts/lib/spaces/places/docker-setup.js';
export type { DockerCheck, DockerSetupJob } from '../../../../contracts/lib/spaces/places/docker-setup.js';

type Options = Parameters<typeof Create>[0];
type Action = DockerSetupJob['action'];
type Memory = Awaited<ReturnType<ReturnType<typeof Create>['describe']>>['memory'];
const remedy = binding<(state: DockerCheck, platform: NodeJS.Platform, find: Options['findProgram'], desktop: () => boolean) =>
  string | null>('isolated.dockerRemedy');
const memory = binding<(fields: unknown[], expression: RegExp) => Memory>('isolated.dockerMemory');
const colimaStart = binding<(profiles: unknown[]) => string[]>('isolated.colimaStart');
export const DOCKER_SETUP_ACTIONS = ['install_all', 'install_cli', 'start_colima', 'start_desktop'];
const supported = (action: string): action is Action => DOCKER_SETUP_ACTIONS.includes(action);

export const createDockerSetup: typeof Create = ({
  runCommand, check, findProgram, environment = process.env, dockerPath = 'docker', wait = pause,
  pathExists = existsSync, home = os.homedir(), platform = process.platform, logger = console,
}) => {
  const env = { ...environment, NONINTERACTIVE: '1', HOMEBREW_NO_ENV_HINTS: '1' };
  let job: DockerSetupJob | null = null;
  const desktop = () => pathExists('/Applications/Docker.app') || pathExists(join(home, 'Applications', 'Docker.app'));
  async function readMemory() {
    try {
      const result = await runCommand(dockerPath, ['info', '--format', '[{{json .MemTotal}},{{json .Name}},{{json .OperatingSystem}}]'],
        { timeoutMs: 10000, env });
      if (result.code !== 0) return null;
      const fields: unknown = JSON.parse(result.stdout);
      return Array.isArray(fields) ? memory(fields, /^colima(?:-[A-Za-z0-9._-]+)?$/) : null;
    } catch { return null; }
  }
  function run(name: string, args: string[], timeoutMs: number) {
    const file = name === '/usr/bin/open' ? name : findProgram(name);
    if (file === null) throw new SpaceError('docker_setup_failed', `${name} was not found`, { output: '' });
    return execute(file, args, timeoutMs);
  }
  async function execute(file: string, args: string[], timeoutMs: number) {
    const result = await runCommand(file, args, { timeoutMs, env, keepTail: true, maxOutputBytes: 262144 });
    if (result.code !== 0) throw new SpaceError('docker_setup_failed', `${basename(file)} ${args.join(' ')} exited with code ${result.code}`,
      { output: `${result.stdout}\n${result.stderr}`.slice(-4000).trim() });
    return { file, stdout: result.stdout };
  }
  async function launch(action: Action) {
    if (action === 'start_desktop') {
      await run('/usr/bin/open', ['-a', 'Docker'], 10000);
      for (let attempt = 0; attempt < 60; attempt++) {
        await wait(3000);
        if ((await check()).available) return;
      }
      throw new SpaceError('docker_setup_timeout', 'Docker Desktop did not start within three minutes', { output: '' });
    }
    if (action === 'install_all') await run('brew', ['install', 'colima', 'docker'], 1200000);
    if (action === 'install_cli') {
      await run('brew', ['install', 'docker'], 1200000);
      if ((await check()).available) return;
    }
    const { stdout, file } = await run('colima', ['list', '--json'], 10000);
    const profiles: unknown[] = [];
    for (const line of stdout.split('\n')) {
      try { profiles.push(JSON.parse(line)); }
      catch { continue; }
    }
    await execute(file, colimaStart(profiles), 900000);
  }
  return {
    readJob: () => job,
    describe: async checked => ({
      remedy: remedy(checked, platform, findProgram, desktop), job, memory: checked.available ? await readMemory() : null,
    }),
    async start(action) {
      if (job?.running) throw new SpaceError('docker_setup_running', 'Docker is already being set up.');
      if (!supported(action)) throw new SpaceError('invalid_request_body', `Unknown action '${action}'.`);
      if (remedy(await check(), platform, findProgram, desktop) !== action) {
        throw new SpaceError('docker_setup_not_offered', 'Docker is in another state now. Check again.');
      }
      const current = { action, running: true, failure: null };
      job = current;
      void launch(action).then(() => { if (job === current) job = null; }, error => {
        logger.warn?.(`[spaces] setting up Docker (${action}) failed: ${error.message}`);
        if (job === current) job = { action, running: false, failure: {
          code: error.code ?? 'docker_setup_failed', message: error.message, output: error.details?.output ?? '',
        } };
      });
      return current;
    },
  };
};
