import { z } from 'zod';
import type { ControlInput } from '../openchamber-control/contracts.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';

const EXAMPLES = new Map(Object.entries({
  'squad.create': 'squad:{title:"Settings audit",goal:"...",approvedModels:["provider/model"],roles:[{name:"check",model:"provider/model"}],tasks:[{key:"audit",title:"Settings accessibility audit",outcome:"...",authority:"...",role:"execute"}]}',
  'squad.configure': 'squad:{roles:[{name:"check",model:"provider/model",limit:2}],tasks:[{key:"audit",dependsOn:["prepare"]}],limit:4}',
  'squad.enqueue': 'squad:{tasks:[{key:"audit",title:"Settings accessibility audit",outcome:"...",authority:"...",role:"execute",dependsOn:["prepare"],acceptance:"..."}]}',
  'squad.answer': 'squad:{key:"audit",answer:"..."}, or for a help request squad:{key:"audit",attempt:1,decision:"approve",reason:"...",helper:{key:"audit-review",title:"Verify audit findings",outcome:"...",authority:"...",role:"execute"}}',
  'squad.accept': 'squad:{key:"audit",reason:"..."}',
  'squad.rework': 'squad:{key:"audit",reason:"..."}',
  'squad.resolve': 'squad:{key:"audit",attempt:1,decision:"retry",reason:"..."}',
  'squad.message': 'squad:{to:{task:"audit"},text:"..."}. to takes one of task, tasks, agent, role or group',
  'squad.knowledge': 'squad:{knowledge:["fact"]} to write, squad:{query:"words",after:0,limit:20} to read',
  'squad.messages': 'squad:{after:0,limit:20}',
  'squad.result': 'squad:{key:"audit"} or squad:{after:0,limit:10}',
}));

type Issue = z.core.$ZodIssue;

const nameOf = (path: Issue['path']) => path.reduce<string>((name, part) => (Number.isInteger(part) ? `${name}[${String(part)}]` : `${name}.${String(part)}`), 'squad');

const depth = (issues: Issue[]) => Math.max(0, ...issues.map(({ path }) => path.length));

const explain = (issue: Issue, parent: Issue['path'] = []): string[] => {
  const path = [...parent, ...issue.path];
  if (issue.code === 'unrecognized_keys') return issue.keys.map((key) => `${nameOf([...path, key])} is not a field`);
  if (issue.code === 'invalid_union') {
    const ranked = [...issue.errors].sort((a, b) => a.length - b.length || depth(b) - depth(a));
    return (ranked[0] ?? []).flatMap((inner) => explain(inner, path));
  }
  return [`${nameOf(path)}: ${issue.message.replace(/^Invalid input: /, '')}`];
};

export const parseSquadInput = <T extends z.ZodType>(action: string, schema: T, raw: ControlInput['squad']): z.output<T> => {
  const parsed = schema.safeParse(raw ?? {});
  if (parsed.success) return parsed.data;
  const problems = [...new Set(parsed.error.issues.flatMap((issue) => explain(issue)))].slice(0, 6);
  const example = EXAMPLES.get(action);
  throw new OpenChamberControlError(`${action} was not applied. ${problems.join('; ')}.${example ? ` Example: ${example}.` : ''}`, 400);
};
