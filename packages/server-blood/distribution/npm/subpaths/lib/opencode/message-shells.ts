import { z } from 'zod';
import { binding } from '../../native.js';
import { readToolEnvelope } from '../openchamber-control/tool-envelope.js';
import type * as API from '../../../contracts/lib/opencode/message-shells.js';

export const PART_SHELLS_HEADER = 'x-openchamber-part-shells';
export const CONTENT_SHELL_METADATA_KEY = 'openchamberContentShell';
export const parsePartShellsHeader: typeof API.parsePartShellsHeader = header => {
  if (typeof header !== 'string') return null;
  const [version, ...names] = header.split(',').map(token => token.trim());
  return version === 'v1' ? new Set(names.filter(Boolean)) : null;
};
const exit = z.object({ exit: z.number().int() });
const nativeExit = (value: unknown) => exit.safeParse(value).data;
const toolKind = (name: string) => name.trim().toLowerCase().replace(/:\d+$/, '').split('.').filter(Boolean).at(-1) ?? '';
const single = z.tuple([z.object({ type: z.literal('text'), text: z.string().max(262144) })]);
function envelope(content: unknown) {
  const parsed = single.safeParse(content).data;
  if (!parsed) return;
  const text = parsed[0].text;
  const head = text.trimStart().slice(0, 48);
  if (/^[{"]/.test(head) && head.includes('schemaVersion')) return readToolEnvelope(text);
}
const cursor = (id: string) => Buffer.from(JSON.stringify({ id, order: 'desc', direction: 'next' })).toString('base64url');
const shell = binding<<T>(page: T, whole: ReadonlySet<string>, query: Parameters<typeof API.shellMessagePage>[2],
  exit: typeof nativeExit, kind: typeof toolKind, read: typeof envelope, encode: typeof cursor) => T>('core.shellPage');
export const shellMessagePage: typeof API.shellMessagePage = (page, whole, query) => shell(page, whole, query, nativeExit, toolKind, envelope, cursor);
