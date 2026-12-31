import { z } from 'zod';
import { binding } from '../../native.js';
import { SpaceError, spaceErrorProperty } from './errors.js';
import { IMAGE_BASH, IMAGE_SH, IMAGE_TIMEOUT } from './layout.js';
import type { SpaceRecord } from '../../../contracts/lib/spaces/space-records.js';
import type { createSpaceSetup as Create, SpaceSetupOptions } from '../../../contracts/lib/spaces/space-setup.js';
export type { SpaceSetupOptions } from '../../../contracts/lib/spaces/space-setup.js';

export const MAX_SETUP_COMMANDS = 100;
export const MAX_SETUP_COMMAND_LENGTH = 4000;
export const MAX_KEPT_OUTPUT_LINES = 200;
export const MAX_KEPT_OUTPUT_CHARACTERS = 32768;
export const setupCommandsSchema = z.array(z.string().max(MAX_SETUP_COMMAND_LENGTH)).max(MAX_SETUP_COMMANDS)
  .transform(entries => entries.filter(entry => entry.trim().length > 0));
const controls = new RegExp(String.raw`\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[@-_]?|(?![\t\n\r])\p{Cc}|[\u202a-\u202e\u2066-\u2069]`, 'gu');
const clean = binding<(value: string, controls: RegExp) => string>('isolated.setupOutput');
export const keptOutputOf = <T>(text: T) => clean(String(text), controls);
const args = binding<(command: string, folder: string, timeout: string, shell: string, script: string) => string[]>('isolated.setupArgs');
const script = `cd -- "$1" || exit 1; exec ${IMAGE_BASH} -c "$2" 2>&1`;
type Run = { index: number; total: number; command: string | undefined; startedAt: string };
const view = binding<(live: Run | undefined, setup?: SpaceRecord['setup']) => ReturnType<ReturnType<typeof Create>['describe']>>('isolated.setupView');

export function createSpaceSetup({ exec, records, now = () => new Date(), logger = console, announce = () => {} }: SpaceSetupOptions) {
  const active = new Map<string, Run>();
  const save = (id: string, setup: SpaceRecord['setup']) => {
    try { records.update(id, { setup }); }
    catch (error) {
      const why = spaceErrorProperty(error, 'code') ?? spaceErrorProperty(error, 'message') ?? error;
      logger.warn?.(`[spaces] the setup of space ${id} could not be remembered: ${why}`);
    }
  };
  async function execute(id: string, folder: string, command: string) {
    const start = now().getTime();
    try {
      const { code, stdout, stderr } = await exec(id, args(command, folder, IMAGE_TIMEOUT, IMAGE_SH, script),
        { timeoutMs: 3660000, maxOutputBytes: 262144, keepTail: true, killTree: true });
      return { exitCode: code, timedOut: code === 124 && now().getTime() - start >= 3600000,
        output: keptOutputOf([stdout, stderr].filter(Boolean).join('\n')) };
    } catch (error) {
      return { exitCode: null, timedOut: error instanceof SpaceError && error.code === 'command_timeout',
        output: keptOutputOf(spaceErrorProperty(error, 'message') ?? String(error)) };
    }
  }
  async function run(id: string, run: Run, folder: string, commands: string[]) {
    const { total, startedAt } = run;
    try {
      for (const [index, command] of commands.entries()) {
        Object.assign(run, { index, command });
        if (index) announce(id);
        const result = await execute(id, folder, command);
        if (result.exitCode === 0) continue;
        save(id, { state: 'failed', total, index, command, ...result, startedAt, finishedAt: now().toISOString() });
        logger.warn?.(`[spaces] setup command ${index + 1} of ${total} failed in space ${id}: exit ${result.exitCode}${result.timedOut ? ', timed out' : ''}`);
        return;
      }
      save(id, { state: 'done', total, finishedAt: now().toISOString() });
    } finally { active.delete(id); announce(id); }
  }
  const start = (id: string, { projectPath, commands }: { projectPath: string; commands: string[] }) => {
    if (active.has(id)) throw new SpaceError('space_setup_running', 'The setup commands of this space are still running. Wait for them to finish.');
    if (!commands.length) throw new SpaceError('invalid_setup_commands', 'There are no setup commands to run.');
    const startedAt = now().toISOString();
    const total = commands.length;
    const live = { index: 0, command: commands[0], total, startedAt };
    active.set(id, live);
    save(id, { state: 'running', total, startedAt });
    announce(id);
    void run(id, live, projectPath, commands);
  };
  return {
    start,
    isRunning: (id: string) => active.has(id),
    describe: (id: string, record: SpaceRecord | null) => view(active.get(id), record?.setup),
    outputOf: (record: SpaceRecord | null) => record?.setup?.state === 'failed' ? record.setup.output : null,
  };
}
