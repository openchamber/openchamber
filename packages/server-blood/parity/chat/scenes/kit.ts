import type { Json } from '../../model.ts';
import type { Control } from '../opencode.ts';
import type { Ask, Step } from '../play.ts';

export const S = 'ses_scene0001';
export const S2 = 'ses_scene0002';
export const S3 = 'ses_scene0003';
export const S4 = 'ses_scene0004';
export const S5 = 'ses_scene0005';
export const S6 = 'ses_scene0006';
export const S7 = 'ses_scene0007';
export const S8 = 'ses_scene0008';
export const dir = '/p/project';
export const other = '/p/other';
export const pid = (place: string) => `path_${Buffer.from(place, 'utf8').toString('base64url')}`;
export const get = (path: string, more: Partial<Ask> = {}): Ask => ({ path, ...more });
export const send = (method: string, path: string, body?: Json, more: Partial<Ask> = {}): Ask => {
  const ask: Ask = { method, path };
  if (body !== undefined) ask.body = body;
  return { ...ask, ...more };
};
export const post = (path: string, body?: Json, more: Partial<Ask> = {}): Ask => send('POST', path, body, more);
export const del = (path: string, more: Partial<Ask> = {}): Ask => send('DELETE', path, undefined, more);
export const raw = (method: string, path: string, text: string, type = 'application/json'): Ask => send(method, path, undefined, { raw: text, type });
export const chat = (id = S, more: Record<string, Json> = {}, messages?: Json[]): Control => {
  const fields = { id, title: 'Scene', directory: dir, agent: 'build', model: { providerID: 'stub', id: 'alpha' },
    time: { created: 1700000000000, updated: 1700000000000 }, ...more };
  const base = { do: 'chat' as const, chat: fields };
  return messages ? { ...base, messages } : base;
};
export const emit = (type: string, data: Json, directory = dir): Step => ({ opencode: { do: 'emit', type, data, directory } });
export const list = (length: number, make: (index: number) => Json): Json[] => Array.from({ length }, (_value, index) => make(index));
export const freshStart = { 'data/managed-opencode/web': 'blocked' };
export const quietRestart = ['^(ready|openchamber:session-statuses-ready)$'];
