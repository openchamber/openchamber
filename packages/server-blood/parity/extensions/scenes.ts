// Scenes of the extensions group. Each starts from the clean folders below /p and seeds what it needs.
import type { Json } from '../model.ts';
import type { Answers } from './world.ts';
import type { Files } from './fixtures.ts';
import { catalog } from './catalog.ts';
import { install } from './install.ts';
import { access } from './access.ts';
import { auth } from './auth.ts';
import { service } from './service.ts';
import { work } from './work.ts';
import { plugin } from './plugin.ts';
import { background } from './background.ts';
import { browser } from './browser.ts';

export type Who = 'owner' | 'device' | 'hub' | 'none';
export type Step = {
  method: string; target: string; who?: Who;
  body?: Json; raw?: string; bytes?: string;
  rawRepeat?: [string, number]; bytesRepeat?: [number, number, number];
  headers?: Record<string, string>; contentType?: string | null;
  settle?: number; keep?: Record<string, string>;
  // A new commit of a local Git repository, before this step's request.
  remote?: { repo: string; files: Record<string, string> };
  // Before this step's request: files that change on disk, then events OpenCode sends.
  write?: Files;
  events?: Json[];
  // The number of package changes is compared as it is.
  exact?: boolean;
  // What a socket sends, and how long its answers are collected.
  say?: Json[];
  listen?: number;
  // Compares the events of `hear` that came since the last such step.
  heard?: boolean;
  // Folders `look` leaves out whose temporary files are listed after this step.
  left?: string[];
  // Requests of other people that stay open while this step is asked. Nobody reads their answers.
  crowd?: { times: number; step: Step };
};
export type Scene = {
  id: string;
  files?: Files;
  opencode?: Record<string, { status?: number; body?: Json; json?: Json } | undefined>;
  world?: Answers;
  repos?: Record<string, Record<string, string>>;
  wait?: number;
  // What other parts of the server read from OpenCode after an event is not this group's business.
  ownOnly?: boolean;
  // Which events a window hears meanwhile on /api/openchamber/events, see `heard`.
  hear?: string;
  steps: Step[];
};
export const get = (target: string, more: Partial<Step> = {}): Step => ({ method: 'GET', target, ...more });
export const post = (target: string, body?: Json, more: Partial<Step> = {}): Step => ({ method: 'POST', target, body, ...more });
export const put = (target: string, body?: Json, more: Partial<Step> = {}): Step => ({ method: 'PUT', target, body, ...more });
export const patch = (target: string, body?: Json, more: Partial<Step> = {}): Step => ({ method: 'PATCH', target, body, ...more });
export const del = (target: string, body?: Json, more: Partial<Step> = {}): Step => ({ method: 'DELETE', target, body, ...more });
export const send = (method: string, target: string, more: Partial<Step> = {}): Step => ({ method, target, ...more });
export const everyone = (step: Step, roles: Who[] = ['owner', 'device', 'hub', 'none']): Step[] => roles.map((who) => ({ ...step, who }));
// The raw bytes of a service transfer frame: 4-byte big-endian head length, JSON head, optional bytes.
export const transferFrame = (head: Json, bytes?: Uint8Array | Buffer): string => {
  const json = Buffer.from(JSON.stringify(head), 'utf8');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(json.length, 0);
  return Buffer.concat([length, json, bytes ? Buffer.from(bytes) : Buffer.alloc(0)]).toString('base64');
};
export const scenes: Scene[] = [...catalog(), ...install(), ...access(), ...auth(), ...service(), ...work(), ...plugin(), ...background(), ...browser()];
