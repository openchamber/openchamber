import { BUILT_IN_EXTENSION, isBuiltIn, isScript } from './builtin-waits.js';
import { scriptHistoryOf } from './script-history.js';
import type { Wait } from './wait-file.js';
import type { ScriptHistory } from './script-history.js';
import type { WaitArgs } from './wake-message.js';

export interface PublicWait extends ScriptHistory {
  waitId: string;
  sessionID: string;
  directory: string | null;
  source: string;
  extension: string;
  title: string;
  label: string | null;
  args: WaitArgs;
  startedAt: number;
  status: 'waking' | 'waiting';
}

export const sourceOf = (wait: Wait) => (isBuiltIn(wait) ? wait.type : `${wait.guestId}/${wait.type}`);

export const toPublicWait = (wait: Wait): PublicWait => ({
  waitId: wait.id,
  sessionID: wait.sessionID,
  directory: wait.directory,
  source: sourceOf(wait),
  extension: wait.extensionName ?? wait.guestId ?? BUILT_IN_EXTENSION,
  title: wait.title,
  label: wait.label,
  args: { ...wait.args },
  startedAt: wait.startedAt,
  status: wait.wake ? 'waking' : 'waiting',
  ...(isScript(wait) ? scriptHistoryOf(wait.state) : undefined),
});
