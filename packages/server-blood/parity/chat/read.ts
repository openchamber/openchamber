import type { Json } from '../model.ts';
import type { Control } from './opencode.ts';
import type { Took, Transcript } from './play.ts';

export type Doc = Record<string, Json>;
export type Question = { method: string; url: string; headers: Record<string, string>; body: string };

export const isDoc = (value: unknown): value is Doc => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
const isTextDoc = (value: unknown): value is Record<string, string> => isDoc(value) && Object.values(value).every(isText);
const missing = (value: unknown) => value === undefined;

export const parse = (text: string): Json => {
  try {
    const value: Json = JSON.parse(text);
    return value;
  } catch { return text; }
};

export const fieldOf = (value: Json | undefined, at: string): Json | undefined => at.split('.').reduce<Json | undefined>((now, key) => {
  if (Array.isArray(now)) return key === 'length' ? now.length : now[Number(key)];
  return isDoc(now) ? now[key] : undefined;
}, value);

export const listAt = (value: Json, key: string): Json[] => {
  const found = fieldOf(value, key);
  return Array.isArray(found) ? found : [];
};

const isTook = (value: unknown): value is Took => isDoc(value) && isText(value.at)
  && (missing(value.status) || typeof value.status === 'number') && (missing(value.missed) || isText(value.missed))
  && (missing(value.headers) || isTextDoc(value.headers)) && (missing(value.files) || isDoc(value.files));

export const readTook = (text: string): Took => {
  const value: unknown = JSON.parse(text);
  if (!isTook(value)) throw new Error(`Not a step of a transcript: ${text.slice(0, 200)}`);
  return value;
};

const isTranscript = (value: unknown): value is Transcript => isDoc(value) && isText(value.scene)
  && Array.isArray(value.took) && value.took.every(isTook)
  && [value.events, value.queue, value.aside, value.sent, value.marks, value.reads].every(isTexts)
  && isDoc(value.sockets) && Object.values(value.sockets).every(isTexts) && (missing(value.asked) || isTexts(value.asked));

export const readTranscript = (line: string): Transcript => {
  const value: unknown = JSON.parse(line);
  if (!isTranscript(value)) throw new Error(`Not a transcript: ${line.slice(0, 200)}`);
  return value;
};

const isQuestion = (value: unknown): value is Question => isDoc(value) && isText(value.method) && isText(value.url) && isText(value.body) && isTextDoc(value.headers);

export const readQuestions = (value: unknown): Question[] => {
  if (!Array.isArray(value) || !value.every(isQuestion)) throw new Error('The stand-in for public services gave something else than questions');
  return value;
};

const acts = {
  chat: (act) => isDoc(act.chat) && isText(act.chat.id),
  end: (act) => isText(act.id),
  start: (act) => isText(act.id),
  compact: (act) => isText(act.id),
  emit: (act) => isText(act.type) && !missing(act.data),
  answer: (act) => isText(act.match),
  set: (act) => isText(act.path) && !missing(act.body),
  automation: (act) => isText(act.id) && !missing(act.change),
  entry: (act) => isText(act.id) && isText(act.key) && isText(act.value),
  jobs: (act) => Array.isArray(act.jobs),
  stream: (act) => typeof act.open === 'boolean',
} satisfies Record<Control['do'], (act: Doc) => boolean>;
const isAct = (name: unknown): name is Control['do'] => isText(name) && Object.hasOwn(acts, name);
const isControl = (value: unknown): value is Control => isDoc(value) && isAct(value.do) && acts[value.do](value);

export const readControl = (text: string): Control => {
  const value: unknown = JSON.parse(text);
  if (!isControl(value)) throw new Error(`OpenCode cannot be told this: ${text.slice(0, 200)}`);
  return value;
};
