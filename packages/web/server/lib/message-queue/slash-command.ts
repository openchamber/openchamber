import { z } from 'zod';
import { isRecord, isString } from '../shared/object-guards.js';
import { awaitCatalog, catalogScope } from './skills.js';

interface FetchOptions {
  directory?: string | undefined;
  method?: string;
  body?: object;
  query?: Record<string, string>;
}

const parseNamedEntries = z.unknown().transform((value): string[] => (
  Array.isArray(value)
    ? value.flatMap((entry) => (isRecord(entry) && isString(entry.name) ? [entry.name] : []))
    : []
)).parse;

const parseLeadingSlash = (text: string) => {
  if (!text.startsWith('/')) return null;
  const separatorIndex = text.indexOf(' ');
  const name = separatorIndex === -1 ? text.slice(1) : text.slice(1, separatorIndex);
  if (!name) return null;
  return { name, argumentsText: separatorIndex === -1 ? '' : text.slice(separatorIndex + 1) };
};

export async function resolveQueuedSlashCommand<Result>(
  text: string,
  directory: string | undefined,
  openCodeFetch: (fetchPath: string, options?: FetchOptions) => Promise<Result>,
): Promise<{ name: string; arguments: string } | null> {
  const parsed = parseLeadingSlash(text);
  if (!parsed) return null;

  await awaitCatalog(openCodeFetch, directory);
  const commandNames = parseNamedEntries(await openCodeFetch('/api/command', catalogScope(directory)));
  const exactCommand = commandNames.find((candidate) => candidate === parsed.name);
  if (exactCommand) {
    return { name: exactCommand, arguments: parsed.argumentsText };
  }

  const lowered = parsed.name.toLowerCase();
  let matchedName: string | null = null;
  for (const candidate of commandNames) {
    if (candidate.toLowerCase() !== lowered) continue;
    if (matchedName !== null && matchedName !== candidate) return null;
    matchedName = candidate;
  }
  if (!matchedName) return null;

  const skillNames = parseNamedEntries(await openCodeFetch('/api/skill', catalogScope(directory)));
  for (const skillName of skillNames) {
    if (skillName === parsed.name) return null;
    if (skillName.toLowerCase() === lowered && skillName !== matchedName) return null;
  }

  return { name: matchedName, arguments: parsed.argumentsText };
}
