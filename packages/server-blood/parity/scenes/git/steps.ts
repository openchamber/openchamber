import type { Json, Step } from '../types.ts';

const get = (path: string, query: Record<string, string> = {}, extra: Partial<Step> = {}): Step => ({
  method: 'GET', path, query, ...extra,
});
const post = (path: string, body: Json = {}, query: Record<string, string> = {}, extra: Partial<Step> = {}): Step => ({
  method: 'POST', path, query, body, ...extra,
});
const put = (path: string, body: Json = {}, query: Record<string, string> = {}, extra: Partial<Step> = {}): Step => ({
  method: 'PUT', path, query, body, ...extra,
});
const del = (path: string, body: Json = {}, query: Record<string, string> = {}, extra: Partial<Step> = {}): Step => ({
  method: 'DELETE', path, query, body, ...extra,
});
const sh = (command: string, extra: Partial<Step> = {}): Step => ({ sh: command, ...extra });

const repoSteps = (directory: string) => ({
  get: (path: string, query: Record<string, string> = {}, extra: Partial<Step> = {}): Step =>
    get(path, { directory, ...query }, extra),
  post: (path: string, body: Json = {}, query: Record<string, string> = {}, extra: Partial<Step> = {}): Step =>
    post(path, body, { directory, ...query }, extra),
  put: (path: string, body: Json = {}, query: Record<string, string> = {}, extra: Partial<Step> = {}): Step =>
    put(path, body, { directory, ...query }, extra),
  del: (path: string, body: Json = {}, query: Record<string, string> = {}, extra: Partial<Step> = {}): Step =>
    del(path, body, { directory, ...query }, extra),
  sh,
});

export { del, get, post, put, repoSteps, sh };
