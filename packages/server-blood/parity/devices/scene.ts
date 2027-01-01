// What a scene of this group is and what it can do.
import type http from 'node:http';
import type { Scene as CoreScene, Sent } from '../stub.ts';

export const PORT = 4500;
// The address other computers would use. It lives on a network card that leads nowhere.
export const LAN = '192.168.77.5';
// owner: the browser with the password. page: our own page before it signed in. The others bring a device key.
export type Role = 'owner' | 'none' | 'page' | 'phone' | 'browser' | 'desktop' | 'hub' | 'revoked' | 'expired' | 'unknown' | (string & {});
export type Ask = { method?: string; path: string; as?: Role; headers?: Record<string, string>; body?: unknown; from?: string | undefined };
export type Answer = { status: number; headers: http.IncomingHttpHeaders; body: string };
export type Stream = { status: number; heard: string[]; ended: boolean; close: () => void; send: (text: string) => void };
export type Run = {
  kind: 'old' | 'blood';
  note: (label: string, value: unknown) => void;
  /** Sends a request and keeps its answer for the comparison. */
  step: (label: string, ask: Ask) => Promise<Answer & { json: Record<string, unknown> }>;
  /** Sends a request without comparing it. */
  ask: (ask: Ask) => Promise<Answer>;
  open: (path: string, as: Role, options?: { socket?: boolean; from?: string; headers?: Record<string, string> }) => Promise<Stream>;
  until: (check: () => Promise<boolean> | boolean, seconds?: number) => Promise<boolean>;
  policy: (value: string | Record<string, unknown> | null) => void;
  start: (args?: string[], env?: Record<string, string>) => Promise<boolean>;
  stop: () => Promise<void>;
  /** The exit code of a server that refused to start. */
  exit: () => Promise<number | null>;
  file: (name: string, text: string, mode?: number) => void;
  /** Gives a folder and everything in it these rights: of folders, of files. */
  rights: (name: string, folders: number, files: number) => void;
  seen: (name: string) => string;
  gone: (name: string) => void;
  say: (events: unknown[]) => void;
  core: () => Sent[];
  scene: (next: CoreScene) => void;
  log: () => string;
  outside: () => Promise<{ method: string; url: string; headers: Record<string, string>; body: string }[]>;
  answers: (next: Record<string, unknown>) => Promise<void>;
  keys: Record<string, string>;
  /** The cookie of the signed-in browser. */
  cookie: () => string;
};
export type Scene = {
  name: string;
  policy?: string | Record<string, unknown>;
  env?: Record<string, string>;
  args?: string[];
  files?: Record<string, string>;
  settings?: Record<string, unknown>;
  /** false when the scene starts the server itself. */
  start?: boolean;
  steps: (run: Run) => Promise<void>;
};
export const scenes: Scene[] = [];
export const scene = (next: Scene) => { scenes.push(next); };
