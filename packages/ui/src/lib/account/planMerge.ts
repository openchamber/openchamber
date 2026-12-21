import type { PlanConflict } from './storage';

export type PlanSide = 'local' | 'remote' | 'both';

export const mergePlanText = (chunks: PlanConflict['chunks'], choices: readonly (PlanSide | undefined)[]): string | null => {
  let index = 0;
  let text = '';
  for (const chunk of chunks) {
    if (chunk.type === 'ok') {
      text += chunk.lines.join('');
      continue;
    }
    const choice = choices[index++];
    if (!choice) return null;
    const local = chunk.local.join('');
    const remote = chunk.remote.join('');
    text += choice === 'local' ? local : choice === 'remote' ? remote : local + (local && !local.endsWith('\n') ? '\n' : '') + remote;
  }
  return text;
};
