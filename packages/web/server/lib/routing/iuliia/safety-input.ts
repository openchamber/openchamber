import { z } from 'zod';

import type { JsonValue } from '../../shared/json-values.js';
import type { SafetyAction } from '../safety-action.js';

export type ToolGlossary = Record<string, string>;
export type ToolExamples = Record<string, [description: string, words: string[]][]>;

export const toolGlossarySchema: z.ZodType<ToolGlossary> = z.record(z.string(), z.string());
export const toolExamplesSchema: z.ZodType<ToolExamples> = z.record(z.string(), z.array(z.tuple([z.string(), z.array(z.string())])));

const NOTE_LIMIT = 6;
const EXAMPLES_KEPT = 2;
const EXAMPLE_MATCH = 0.6;
const NOTES_FIT_BELOW = 20_000;

const WORD = String.raw`\p{L}\p{N}_`;
const BOUNDARY = `(?:(?<![${WORD}])(?=[${WORD}])|(?<=[${WORD}])(?![${WORD}]))`;
const SPACE = String.raw`[\t\n\v\f\r \x1c-\x1f\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]`;
const NOT_SPACE = SPACE.replace('[', '[^');
const WRAPPERS = new RegExp(`${BOUNDARY}(?:sudo|xargs|exec|nohup|time|env|command|doas|do|then|else|elif|if|while|until)${SPACE}+(?:-${NOT_SPACE}+${SPACE}+)*`, 'gu');
const NOT_TOOLS = new Set(['for', 'done', 'fi', 'esac', 'case', 'in', 'cd', 'echo', 'true', 'false', 'export', 'set', 'local', 'return', 'exit']);
const TOOL_AT = new RegExp(String.raw`(?:^|&&|\|\||[;|\n(\x60])${SPACE}*(?:[A-Za-z_][${WORD}]*=${NOT_SPACE}*${SPACE}+)*([A-Za-z][${WORD}.+-]*)(?:[ \t]+([a-z][a-z0-9-]*))?`, 'gu');
const COMMAND_WORDS = new RegExp(`[A-Za-z][${WORD}-]*|--?[A-Za-z][${WORD}-]*`, 'gu');
const TRAILING_VERSION = /[0-9.]+$/;

const textSchema = z.string().catch('');
const stringSchema = z.string();
const scalarSchema = z.union([z.number(), z.boolean()]);

const nearestExamples = (examples: ToolExamples, page: string, commandWords: Set<string>) => {
  const scored: [share: number, length: number, description: string][] = [];
  for (const [description, words] of examples[page] ?? []) {
    if (words.length < 2) continue;
    const share = words.filter((word) => commandWords.has(word)).length / words.length;
    if (share >= EXAMPLE_MATCH) scored.push([share, words.length, description]);
  }
  scored.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  return scored.slice(0, EXAMPLES_KEPT).map(([, , description]) => description);
};

export const toolNotes = (command: string, glossary: ToolGlossary, examples: ToolExamples) => {
  const notes: string[] = [];
  const seen = new Set<string>();
  const commandWords = new Set(command.toLowerCase().match(COMMAND_WORDS) ?? []);
  for (const match of command.replace(WRAPPERS, '').matchAll(TOOL_AT)) {
    const tool = (match[1] ?? '').toLowerCase();
    const sub = (match[2] ?? '').toLowerCase();
    if (NOT_TOOLS.has(tool)) continue;
    const tries: [key: string, shown: string][] = [
      ...(sub ? [[`${tool}-${sub}`, `${tool} ${sub}`] satisfies [string, string]] : []),
      [tool, tool],
      [tool.replace(TRAILING_VERSION, ''), tool],
    ];
    const found = tries.find(([key]) => Object.hasOwn(glossary, key));
    if (found && !seen.has(found[1])) {
      const [key, shown] = found;
      seen.add(shown);
      const like = nearestExamples(examples, key, commandWords);
      notes.push(`${shown}: ${glossary[key]}${like.length ? ` Like: ${like.join('; ')}.` : ''}`);
    }
    if (notes.length >= NOTE_LIMIT) break;
  }
  return notes;
};

const pythonJson = (value: JsonValue | undefined): string => {
  if (value === null || value === undefined) return 'null';
  const text = stringSchema.safeParse(value);
  if (text.success) return JSON.stringify(text.data).replaceAll('\u007f', String.raw`\u007f`);
  if (scalarSchema.safeParse(value).success) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(pythonJson).join(', ')}]`;
  return `{${Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}: ${pythonJson(item)}`).join(', ')}}`;
};

const pythonText = (value: JsonValue | undefined) => {
  if (value === null || value === undefined) return 'None';
  return stringSchema.safeParse(value).data ?? pythonJson(value);
};

export const renderSafetyInput = (action: SafetyAction, glossary: ToolGlossary, examples: ToolExamples) => {
  const { metadata } = action;
  if (action.type === 'bash') {
    const command = textSchema.parse(metadata.command);
    const notes = command.length < NOTES_FIT_BELOW ? toolNotes(command, glossary, examples) : [];
    return notes.length ? `bash\n${command}\n# tools\n${notes.join('\n')}` : `bash\n${command}`;
  }
  if (action.type === 'edit') {
    const paths = Array.isArray(metadata.filePath) ? metadata.filePath : [metadata.filePath];
    return `edit\nfiles: ${paths.map(pythonText).join(', ')}\n${textSchema.parse(metadata.diff)}`;
  }
  if (action.type === 'webfetch') return `webfetch\n${textSchema.parse(metadata.url)}`;
  return `${action.type}\n${pythonJson(metadata)}`;
};
