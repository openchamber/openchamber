import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/message-queue/slash-command.js';
import { awaitCatalog, catalogScope } from './skills.js';

const parse = binding<(text: string) => Awaited<ReturnType<typeof API.resolveQueuedSlashCommand>>>('mqSchedule.slash');
const match = binding<<Result>(name: string, entries: Result, command?: string) => string | null>('mqSchedule.matchCommand');
export const resolveQueuedSlashCommand: typeof API.resolveQueuedSlashCommand = async (text, directory, fetch) => {
  const parsed = parse(text);
  if (!parsed) return null;
  await awaitCatalog(fetch, directory);
  const name = match(parsed.name, await fetch('/api/command', catalogScope(directory)));
  if (!name || name === parsed.name) return name ? parsed : null;
  const found = match(parsed.name, await fetch('/api/skill', catalogScope(directory)), name);
  return found ? { name: found, arguments: parsed.arguments } : null;
};
