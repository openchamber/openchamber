import type { Json } from './model.ts';
import type { Server } from './stand.ts';
import type { Scene } from './scenes.ts';

export type Asked = { method: string; url: string; headers: Record<string, string>; body: string };
export type CaseLine = { key: string; old: Json; shaky?: string[] };
export type ClientRequest = { label: string; clientKind: 'hub' | 'mobile'; hubServerId?: string };
export type CoreLine = { method: string; path: string; body: string };

export const isJsonObject = (value: Json | undefined): value is { [key: string]: Json } => value !== null && typeof value === 'object' && !Array.isArray(value);
export const isJsonArray = (value: Json): value is Json[] => Array.isArray(value);
export const isText = (value: Json | undefined): value is string => typeof value === 'string';
const isTextOrNothing = (value: Json | undefined): boolean => value === undefined || isText(value);
const holdsTexts = (value: { [key: string]: Json }, names: string[]): boolean => names.every((name) => isText(value[name]));
const isStringArray = (value: Json): value is string[] => Array.isArray(value) && value.every(isText);
const isStringRecord = (value: Json): value is Record<string, string> => isJsonObject(value) && Object.values(value).every(isText);

const isCaseLine = (value: Json): value is Json & CaseLine => isJsonObject(value) && isText(value.key) && Object.hasOwn(value, 'old') && (value.shaky === undefined || isStringArray(value.shaky));

const isServer = (value: Json): value is Json & Server => isJsonObject(value)
  && holdsTexts(value, ['name', 'url', 'cookie', 'dir', 'hook', 'stub'])
  && (value.open === undefined || value.open === true || value.open === false)
  && isTextOrNothing(value.openCookie) && isTextOrNothing(value.world);

const isServerList = (value: Json): value is Json & Server[] => isJsonArray(value) && value.every(isServer);
const isState = (value: Json): value is Json & { servers: Server[] } => isJsonObject(value) && isServerList(value.servers);
const isAsked = (value: Json): value is Json & Asked => isJsonObject(value) && holdsTexts(value, ['method', 'url', 'body']) && isStringRecord(value.headers);
const isCoreLine = (value: Json): value is Json & CoreLine => isJsonObject(value) && holdsTexts(value, ['method', 'path', 'body']);

export const readAskedList = (value: Json): Asked[] => {
  if (!isJsonArray(value)) throw new Error('the world log is not a list');
  const list: Asked[] = [];
  for (const item of value) {
    if (!isAsked(item)) throw new Error('a world log entry is not a request');
    list.push(item);
  }
  return list;
};

export const sceneList = (file: string, exported: Scene[] | undefined): Scene[] => {
  if (!Array.isArray(exported)) throw new Error(`${file} has no list of scenes as its default export`);
  return exported;
};

export const readCoreLog = (value: Json): CoreLine[] => {
  if (!isJsonArray(value)) throw new Error('the OpenCode log is not a list');
  const list: CoreLine[] = [];
  for (const item of value) {
    if (!isCoreLine(item)) throw new Error('an OpenCode log entry is not a request');
    list.push(item);
  }
  return list;
};

export const readCaseLine = (line: string): CaseLine => {
  const value: Json = JSON.parse(line);
  if (!isCaseLine(value)) throw new Error('a recorded case line must hold a key, old and optional shaky');
  return value;
};

export const readServers = async (file: string): Promise<Server[]> => {
  const value: Json = await Bun.file(file).json();
  if (!isState(value)) throw new Error(`${file} does not hold a list of servers`);
  return value.servers;
};

export const childOf = (value: Json | undefined, part: string): Json | undefined => {
  if (isJsonObject(value)) return value[part];
  return Array.isArray(value) ? value.find((_, index) => String(index) === part) : undefined;
};
