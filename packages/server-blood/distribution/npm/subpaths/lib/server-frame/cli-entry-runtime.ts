import { binding } from '../../native.js';
import type { runCliEntryIfMain as Run } from '../../../contracts/lib/server-frame/cli-entry-runtime.js';

type Options = Parameters<typeof Run>[0];
const start = binding<(options: Options) => ReturnType<Options['startServer']> | undefined>('frame.start');
export const runCliEntryIfMain: typeof Run = options => {
  start(options)?.catch(error => {
    console.error('Failed to start server:', error);
    options.process.exit(1);
  });
};
