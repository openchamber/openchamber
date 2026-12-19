import { waitCheckOutcomeSchema } from '@openchamber/sdk/schemas';

import type { Wait } from './wait-file.js';

export interface CheckResultHandlers {
  isCurrent: (wait: Wait) => boolean;
  endUnreadable: (wait: Wait) => void;
  removeCompleted: (wait: Wait) => Promise<void>;
}

const hasCheckId = (value: unknown): value is { id: string } => value !== null
  && typeof value === 'object' && 'id' in value && typeof value.id === 'string';

export const applyCheckResults = async (batch: Wait[], results: unknown[], handlers: CheckResultHandlers) => {
  const byId = new Map(batch.map((wait) => [wait.id, wait]));
  const completed: Wait[] = [];
  for (const entry of results) {
    const wait = hasCheckId(entry) ? byId.get(entry.id) : undefined;
    if (!wait || !handlers.isCurrent(wait) || wait.wake) continue;
    const outcome = waitCheckOutcomeSchema.safeParse(entry);
    if (!outcome.success) {
      handlers.endUnreadable(wait);
    } else if ('complete' in outcome.data) {
      completed.push(wait);
      byId.delete(wait.id);
    } else if (outcome.data.fired) {
      wait.wake = { outcome: 'fired', summary: outcome.data.summary, messageID: null };
    } else {
      if (outcome.data.state !== undefined) wait.state = outcome.data.state;
      if (outcome.data.label !== undefined) wait.label = outcome.data.label;
    }
  }
  for (const wait of completed) await handlers.removeCompleted(wait);
};
