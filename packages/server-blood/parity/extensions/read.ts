import type { Json } from '../model.ts';
import type { Server } from '../stand.ts';

export type Fields = { [key: string]: Json };
export type Seen = { status: number; headers: Record<string, string>; text: string; files: Record<string, string>; sent: string[]; world: string[]; heard?: string[] };
export type Saved = { mark: string; seen: Seen };

export const isFields = (value: Json | undefined): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
export const parse = (text: string): Json | undefined => { try { return JSON.parse(text); } catch { return undefined; } };
export const fieldsOf = (value: Json | undefined): Fields => { if (isFields(value)) return value; throw new Error(`Expected an object, got ${JSON.stringify(value)}`); };
export const listOf = (value: Json | undefined): Json[] => { if (Array.isArray(value)) return value; throw new Error(`Expected a list, got ${JSON.stringify(value)}`); };
export const textOf = (value: Json | undefined): string => { if (typeof value === 'string') return value; throw new Error(`Expected a text, got ${JSON.stringify(value)}`); };
export const numberOf = (value: Json | undefined): number => { if (typeof value === 'number') return value; throw new Error(`Expected a number, got ${JSON.stringify(value)}`); };
const textsOf = (value: Json | undefined) => Object.fromEntries(Object.entries(fieldsOf(value)).map(([key, item]) => [key, textOf(item)]));

export const seenOf = (value: Json | undefined): Seen => {
  const row = fieldsOf(value);
  const seen: Seen = { status: numberOf(row.status), headers: textsOf(row.headers), text: textOf(row.text), files: textsOf(row.files), sent: listOf(row.sent).map(textOf), world: listOf(row.world).map(textOf) };
  if (row.heard !== undefined) seen.heard = listOf(row.heard).map(textOf);
  return seen;
};
export const savedOf = (line: string) => {
  const row = fieldsOf(parse(line));
  return { id: textOf(row.id), steps: listOf(row.steps).map((item): Saved => { const step = fieldsOf(item); return { mark: textOf(step.mark), seen: seenOf(step.seen) }; }) };
};
export const serversOf = (text: string) => listOf(fieldsOf(parse(text)).servers).map((item): Server => {
  const row = fieldsOf(item);
  const server: Server = { name: textOf(row.name), url: textOf(row.url), cookie: textOf(row.cookie), dir: textOf(row.dir), hook: textOf(row.hook), stub: textOf(row.stub) };
  if (row.world !== undefined) server.world = textOf(row.world);
  return server;
});
