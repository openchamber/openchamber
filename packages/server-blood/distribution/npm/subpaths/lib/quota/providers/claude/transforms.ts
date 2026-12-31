import { z } from 'zod';
import { normalize } from '../../../../quota-reader.js';
import type { toClaudeUsage as Transform } from '../../../../../contracts/lib/quota/providers/claude/transforms.js';

export const toClaudeUsage: typeof Transform = z.unknown().transform(payload => {
  const usage = normalize('claude', 'Claude', { status: 200, body: JSON.stringify(payload) }).usage;
  return { windows: usage?.windows ?? {}, models: usage?.models ?? {} };
}).parse;
