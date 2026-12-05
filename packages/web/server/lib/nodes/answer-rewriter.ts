import { StringDecoder } from 'node:string_decoder';
import { Transform } from 'node:stream';

import { isString } from '../event-stream/guards.js';

type Frame = { kind: 'object'; key: string | null; awaitingKey: boolean } | { kind: 'array' };

export type AnswerPath = readonly string[];

const ANY_INDEX = '*';
const SPECIAL = /["\\]/g;
export const MAX_CAPTURED_LENGTH = 64 * 1024;
export const UNREADABLE_LINE_CODE = 'node_answer_unreadable';

const pathOf = (frames: Frame[]) => frames.map((frame) => (frame.kind === 'array' ? ANY_INDEX : frame.key ?? ''));

const matches = (paths: readonly AnswerPath[], path: string[]) => paths.some((candidate) => (
  candidate.length === path.length && candidate.every((segment, index) => segment === path[index])
));

const decodeString = (raw: string): string | null => {
  try {
    const parsed: unknown = JSON.parse(`"${raw}"`);
    return isString(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const createFieldRewriter = (paths: readonly AnswerPath[], rewrite: (value: string) => string, maxCaptured: number) => {
  let frames: Frame[] = [];
  let inString = false;
  let escaped = false;
  let stringRole: 'key' | 'captured' | 'passed' = 'passed';
  let raw = '';
  let failed = false;
  let rewritten: string | null = null;

  const top = () => frames[frames.length - 1];

  const closeString = () => {
    inString = false;
    const frame = top();
    if (stringRole === 'key' && frame?.kind === 'object') {
      frame.key = decodeString(raw);
      return '"';
    }
    if (stringRole === 'captured') {
      const value = decodeString(raw);
      if (value === null) {
        failed = true;
        return `"${raw}"`;
      }
      rewritten = rewrite(value);
      return JSON.stringify(rewritten);
    }
    return '"';
  };

  const inStringStep = (char: string) => {
    const kept = stringRole !== 'passed';
    if (escaped) {
      escaped = false;
      if (kept) raw += char;
      return stringRole === 'captured' ? '' : char;
    }
    if (char === '\\') {
      escaped = true;
      if (kept) raw += char;
      return stringRole === 'captured' ? '' : char;
    }
    if (char === '"') return closeString();
    if (kept) raw += char;
    if (stringRole === 'captured' && raw.length > maxCaptured) {
      failed = true;
      stringRole = 'passed';
      return `"${raw}`;
    }
    return stringRole === 'captured' ? '' : char;
  };

  const step = (char: string): string => {
    if (inString) return inStringStep(char);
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
        if (frames.pop() === undefined) failed = true;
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

  const write = (text: string) => {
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

  const pending = () => (inString && stringRole === 'captured' ? `"${raw}` : '');

  const endRecord = () => {
    const tail = pending();
    const result = { tail, complete: !failed && !inString && frames.length === 0, rewritten };
    frames = [];
    inString = false;
    escaped = false;
    stringRole = 'passed';
    raw = '';
    failed = false;
    rewritten = null;
    return result;
  };

  return { write, pending, endRecord };
};

export function createAnswerRewriter(paths: readonly AnswerPath[], rewrite: (value: string) => string) {
  const decoder = new StringDecoder('utf8');
  const fields = createFieldRewriter(paths, rewrite, Number.POSITIVE_INFINITY);
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      callback(null, fields.write(decoder.write(chunk)));
    },
    flush(callback) {
      callback(null, fields.write(decoder.end()) + fields.pending());
    },
  });
}

export function createLineRewriter(paths: readonly AnswerPath[], rewrite: (value: string) => string, onUnreadable: () => void, maxCaptured = MAX_CAPTURED_LENGTH) {
  const decoder = new StringDecoder('utf8');
  const fields = createFieldRewriter(paths, rewrite, maxCaptured);
  let warned = false;
  let sawContent = false;

  const endLine = () => {
    const { tail, complete, rewritten } = fields.endRecord();
    const had = sawContent;
    sawContent = false;
    if (complete || !had) return tail;
    if (!warned) {
      warned = true;
      onUnreadable();
    }
    if (rewritten === null) return tail;
    return `${tail}\n${JSON.stringify({ directory: rewritten, error: 'The machine\'s answer for this folder could not be read.', code: UNREADABLE_LINE_CODE })}`;
  };

  const take = (text: string) => {
    let out = '';
    let rest = text;
    let newline = rest.indexOf('\n');
    while (newline !== -1) {
      const segment = rest.slice(0, newline);
      if (segment.trim().length > 0) sawContent = true;
      out += `${fields.write(segment)}${endLine()}\n`;
      rest = rest.slice(newline + 1);
      newline = rest.indexOf('\n');
    }
    if (rest.trim().length > 0) sawContent = true;
    return out + fields.write(rest);
  };

  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      callback(null, take(decoder.write(chunk)));
    },
    flush(callback) {
      callback(null, take(decoder.end()) + endLine());
    },
  });
}
