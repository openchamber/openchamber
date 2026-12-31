import { binding } from '../../native.js';
import { OpenChamberControlError } from './error.js';
import type { TerminalReadDependencies } from '../../../contracts/lib/openchamber-control/terminal-read.js';

type Create = typeof import('../../../contracts/lib/openchamber-control/terminal-read.js').createTerminalReadAction;
type Action = ReturnType<Create>;
const read = binding<(settings: Awaited<ReturnType<TerminalReadDependencies['readSettings']>>, runtime: TerminalReadDependencies['getTerminalRuntime'], action: string,
  input: Parameters<Action>[1], directory: Parameters<Action>[2], error: typeof OpenChamberControlError) => Awaited<ReturnType<Action>>>('core.terminal');

export const createTerminalReadAction: Create = ({ readSettings, getTerminalRuntime }) =>
  async (action, input = {}, contextDirectory) =>
    read(await readSettings().catch(() => null), getTerminalRuntime, action, input, contextDirectory, OpenChamberControlError);
