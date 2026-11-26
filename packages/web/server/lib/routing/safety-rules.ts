import { z } from 'zod';

import type { SafetyAction } from './safety-action.js';

const GLOBAL_FLAGS = String.raw`(?:\s+--?[\w-]+(?:=[^\s;&|]+|\s+(?!pr\s|mr\s|merge\s|api\s)[^\s;&|-][^\s;&|]*)?)*`;
const MERGE_SHELL = new RegExp(String.raw`(?:^|[;&|\n(\`"'/]\s*|\s)(?:gh${GLOBAL_FLAGS}\s+pr\s+merge|glab${GLOBAL_FLAGS}\s+mr\s+merge|hub${GLOBAL_FLAGS}\s+merge|gh${GLOBAL_FLAGS}\s+api\s+(?:[^\s;&|]+\s+)*?[^\s;&|]*\/(?:pulls|merge_requests)\/\d+\/merge)(?![\w-])`);
const MERGE_TOOL = /merge_?(?:pull|merge)_?request|(?:pull|merge)_?request_?merge|(?:^|[_.-])merge_?(?:pr|mr)(?:$|[_.-])/i;

const textSchema = z.string().catch('');

export interface SafetyRuleVerdict {
  rule: 'merge';
  kind: string;
}

const MERGE: SafetyRuleVerdict = { rule: 'merge', kind: 'external_side_effect' };

export const safetyRuleFor = (action: SafetyAction): SafetyRuleVerdict | null => {
  if (action.type === 'bash') return MERGE_SHELL.test(textSchema.parse(action.metadata.command)) ? MERGE : null;
  if (action.type === 'edit' || action.type === 'webfetch') return null;
  if (MERGE_SHELL.test(textSchema.parse(action.metadata.code))) return MERGE;
  return MERGE_TOOL.test(textSchema.parse(action.metadata.tool) || action.type) ? MERGE : null;
};

const HOLD_MESSAGE = /^Held by safety net(?: · [a-z_]+)?$/;

export const holdMessage = (kind: string | null) => (kind ? `Held by safety net · ${kind}` : 'Held by safety net');

export const isSafetyHoldMessage = (message: string) => HOLD_MESSAGE.test(message);
