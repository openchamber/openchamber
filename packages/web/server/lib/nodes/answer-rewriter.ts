import { StringDecoder } from 'node:string_decoder';
import { Transform } from 'node:stream';

import type { JsonValue } from '../event-stream/contracts.js';
import { isJsonObject, isString } from '../event-stream/guards.js';

type Frame = { kind: 'object'; key: string | null; awaitingKey: boolean } | { kind: 'array' };

export type AnswerPath = readonly string[];

const ANY_INDEX = '*';

const pathOf = (frames: Frame[]) => frames.map((frame) => (frame.kind === 'array' ? ANY_INDEX : frame.key ?? ''));

const matches = (paths: readonly AnswerPath[], path: string[]) => paths.some((candidate) => (
  candidate.length === path.length && candidate.every((segment, index) => segment === path[index])
));

const SPECIAL = /["\\]/g;

const decodeString = (raw: string): string | null => {
  try {
    const parsed: unknown = JSON.parse(`"${raw}"`);
    return isString(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

export function createAnswerRewriter(paths: readonly AnswerPath[], rewrite: (value: string) => string) {
  const decoder = new StringDecoder('utf8');
  const frames: Frame[] = [];
  let inString = false;
  let escaped = false;
  let stringRole: 'key' | 'captured' | 'passed' = 'passed';
  let raw = '';

  const top = () => frames[frames.length - 1];

  const step = (char: string): string => {
    if (inString) {
      if (escaped) {
        escaped = false;
        if (stringRole !== 'passed') raw += char;
        return stringRole === 'captured' ? '' : char;
      }
      if (char === '\\') {
        escaped = true;
        if (stringRole !== 'passed') raw += char;
        return stringRole === 'captured' ? '' : char;
      }
      if (char !== '"') {
        if (stringRole !== 'passed') raw += char;
        return stringRole === 'captured' ? '' : char;
      }
      inString = false;
      const frame = top();
      if (stringRole === 'key' && frame?.kind === 'object') {
        frame.key = decodeString(raw);
        return char;
      }
      if (stringRole === 'captured') {
        const value = decodeString(raw);
        return value === null ? `"${raw}"` : JSON.stringify(rewrite(value));
      }
      return char;
    }
    const frame = top();
    switch (char) {
      case '"': {
        inString = true;
        raw = '';
        if (frame?.kind === 'object' && frame.awaitingKey) {
          stringRole = 'key';
          return char;
        }
        stringRole = matches(paths, pathOf(frames)) ? 'captured' : 'passed';
        return stringRole === 'captured' ? '' : char;
      }
      case '{':
        frames.push({ kind: 'object', key: null, awaitingKey: true });
        return char;
      case '[':
        frames.push({ kind: 'array' });
        return char;
      case '}':
      case ']':
        frames.pop();
        return char;
      case ':':
        if (frame?.kind === 'object') frame.awaitingKey = false;
        return char;
      case ',':
        if (frame?.kind === 'object') {
          frame.awaitingKey = true;
          frame.key = null;
        }
        return char;
      default:
        return char;
    }
  };

  const rewriteText = (text: string) => {
    let out = '';
    let at = 0;
    while (at < text.length) {
      if (inString && stringRole === 'passed' && !escaped) {
        SPECIAL.lastIndex = at;
        const next = SPECIAL.exec(text)?.index ?? text.length;
        out += text.slice(at, next);
        at = next;
        if (at >= text.length) break;
      }
      out += step(text.charAt(at));
      at += 1;
    }
    return out;
  };

  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      callback(null, rewriteText(decoder.write(chunk)));
    },
    flush(callback) {
      const rest = rewriteText(decoder.end());
      callback(null, inString && stringRole === 'captured' ? `${rest}"${raw}` : rest);
    },
  });
}

export const MAX_LINE_LENGTH = 64 * 1024 * 1024;

const rewriteAt = (value: JsonValue, path: readonly string[], rewrite: (value: string) => string): JsonValue => {
  const [head, ...rest] = path;
  if (head === undefined) return isString(value) ? rewrite(value) : value;
  if (head === ANY_INDEX) return Array.isArray(value) ? value.map((entry) => rewriteAt(entry, rest, rewrite)) : value;
  const field = isJsonObject(value) ? value[head] : undefined;
  if (!isJsonObject(value) || field === undefined) return value;
  return { ...value, [head]: rewriteAt(field, rest, rewrite) };
};

export function createLineRewriter(paths: readonly AnswerPath[], rewrite: (value: string) => string, onMalformed: () => void, maxLineLength = MAX_LINE_LENGTH) {
  let pending = '';
  let passing = false;
  let warned = false;
  const malformed = () => {
    if (warned) return;
    warned = true;
    onMalformed();
  };
  const rewriteLine = (line: string) => {
    if (line.trim().length === 0) return line;
    let parsed: JsonValue;
    try {
      parsed = JSON.parse(line);
    } catch {
      malformed();
      return line;
    }
    return JSON.stringify(paths.reduce<JsonValue>((value, path) => rewriteAt(value, path, rewrite), parsed));
  };
  const boundedLine = (line: string) => {
    if (line.length <= maxLineLength) return rewriteLine(line);
    malformed();
    return line;
  };
  const take = (text: string) => {
    let out = '';
    let rest = text;
    let newline = rest.indexOf('\n');
    while (newline !== -1) {
      const segment = rest.slice(0, newline);
      out += passing ? `${segment}\n` : `${boundedLine(pending + segment)}\n`;
      pending = '';
      passing = false;
      rest = rest.slice(newline + 1);
      newline = rest.indexOf('\n');
    }
    if (passing) return out + rest;
    pending += rest;
    if (pending.length > maxLineLength) {
      malformed();
      out += pending;
      pending = '';
      passing = true;
    }
    return out;
  };
  const decoder = new StringDecoder('utf8');
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      callback(null, take(decoder.write(chunk)));
    },
    flush(callback) {
      const tail = take(decoder.end());
      callback(null, passing ? tail : tail + boundedLine(pending));
    },
  });
}
