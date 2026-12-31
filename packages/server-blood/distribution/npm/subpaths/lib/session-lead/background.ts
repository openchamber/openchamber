import { z } from 'zod';
import { binding } from '../../native.js';
import { isRunningJob } from '../opencode/session-activity.js';
import type * as API from '../../../contracts/lib/session-lead/background.js';

const info = z.object({
  id: z.string(), sessionID: z.string(), status: z.string(), kind: z.enum(['shell', 'image', 'video', 'codemode']),
  time: z.object({ started: z.number() }),
});
const update = z.object({ data: z.object({ info }) });
type Track = typeof API.trackBackground;
const create = binding<(options: Parameters<Track>[0], schema: typeof update, running: typeof isRunningJob) => ReturnType<Track>>('lead.background');
export const trackBackground: Track = options => create(options, update, isRunningJob);
