import { z } from 'zod';
import type { ControlInput } from '../openchamber-control/contracts.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';

const EXAMPLES = new Map(Object.entries({
  area: 'area:"chat-input"',
  'map.write': 'map.write {area:"chat-input",map:{title:"Message composer",files:[{path:"src/chat/Composer.tsx",what:"draws the composer, sends on Enter"}],rules:[{text:"Never store a draft in component state",source:"src/chat/DOCUMENTATION.md"}],run:"bun test src/chat",traps:["Enter is handled twice on iOS"]}}. To change parts, send only those',
  report: 'map:{missing:["where drafts are saved: src/chat/drafts.ts"],wrong:["Composer.tsx no longer handles paste"]}, each at most 20 short lines',
}));

const nameOf = (parts: readonly PropertyKey[], root: string) => parts.reduce<string>((name, part) => (
  Number.isInteger(part) ? `${name}[${String(part)}]` : `${name}.${String(part)}`), root);

export const parseMapInput = <T extends z.ZodType>(form: 'area' | 'map.write' | 'report', root: string, schema: T, raw: ControlInput['map']): z.output<T> => {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const problems = parsed.error.issues.slice(0, 6).map((issue) => (issue.code === 'unrecognized_keys'
    ? issue.keys.map((key) => `${nameOf([...issue.path, key], root)} is not a field`).join('; ')
    : `${nameOf(issue.path, root)}: ${issue.message.replace(/^Invalid input: /, '')}`));
  throw new OpenChamberControlError(`${problems.join('; ')}. Example: ${EXAMPLES.get(form)}.`, 400);
};
