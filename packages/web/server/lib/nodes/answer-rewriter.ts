import { StringDecoder } from 'node:string_decoder';
import { Transform } from 'node:stream';

import { isString } from '../event-stream/guards.js';

type Frame = { kind: 'object'; key: string | null } | { kind: 'array' };

type Expect = 'value' | 'valueOrEnd' | 'key' | 'keyOrEnd' | 'colon' | 'commaOrEnd' | 'done';

export type AnswerPath = readonly string[];

const ANY_INDEX = '*';
const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const FIRST_PRINTABLE = 0x20;

const nextSpecial = (text: string, from: number) => {
  for (let index = from; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === QUOTE || code === BACKSLASH || code < FIRST_PRINTABLE) return index;
  }
  return text.length;
};
const ESCAPES = new Set(['"', '\\', '/', 'b', 'f', 'n', 'r', 't', 'u']);
const HEX_DIGIT = /^[0-9A-Fa-f]$/;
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

const SCALAR = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)$/;
const WHITESPACE = new Set([' ', '\t', '\r', '\n']);
const VALUE_POSITIONS = new Set<Expect>(['value', 'valueOrEnd']);
const KEY_POSITIONS = new Set<Expect>(['key', 'keyOrEnd']);

const createFieldRewriter = (paths: readonly AnswerPath[], rewrite: (value: string) => string, maxCaptured: number) => {
  let frames: Frame[] = [];
  let expect: Expect = 'value';
  let scalar = '';
  let inString = false;
  let escaped = false;
  let unicodeLeft = 0;
  let stringRole: 'key' | 'captured' | 'passed' = 'passed';
  let raw = '';
  let failed = false;
  let rewritten: string | null = null;

  const top = () => frames[frames.length - 1];

  const valueDone = () => {
    expect = frames.length === 0 ? 'done' : 'commaOrEnd';
  };

  const finishScalar = () => {
    if (scalar === '') return;
    if (!SCALAR.test(scalar)) failed = true;
    scalar = '';
    valueDone();
  };

  const closeString = () => {
    inString = false;
    const frame = top();
    if (stringRole === 'key') {
      if (frame?.kind === 'object') frame.key = decodeString(raw);
      expect = 'colon';
      return '"';
    }
    valueDone();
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
    if (unicodeLeft > 0) {
      unicodeLeft -= 1;
      if (!HEX_DIGIT.test(char)) failed = true;
      if (kept) raw += char;
      return stringRole === 'captured' ? '' : char;
    }
    if (escaped) {
      escaped = false;
      if (!ESCAPES.has(char)) failed = true;
      if (char === 'u') unicodeLeft = 4;
      if (kept) raw += char;
      return stringRole === 'captured' ? '' : char;
    }
    if (char.charCodeAt(0) < FIRST_PRINTABLE) failed = true;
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

  const open = (frame: Frame, next: Expect) => {
    if (!VALUE_POSITIONS.has(expect)) failed = true;
    frames.push(frame);
    expect = next;
  };

  const close = (kind: Frame['kind'], empty: Expect) => {
    finishScalar();
    if (top()?.kind !== kind || (expect !== empty && expect !== 'commaOrEnd')) failed = true;
    frames.pop();
    valueDone();
  };

  const step = (char: string): string => {
    if (inString) return inStringStep(char);
    if (WHITESPACE.has(char)) {
      finishScalar();
      return char;
    }
    switch (char) {
      case '"':
        finishScalar();
        inString = true;
        raw = '';
        if (KEY_POSITIONS.has(expect)) {
          stringRole = 'key';
          return char;
        }
        if (!VALUE_POSITIONS.has(expect)) failed = true;
        stringRole = !failed && matches(paths, pathOf(frames)) ? 'captured' : 'passed';
        return stringRole === 'captured' ? '' : char;
      case '{':
        finishScalar();
        open({ kind: 'object', key: null }, 'keyOrEnd');
        return char;
      case '[':
        finishScalar();
        open({ kind: 'array' }, 'valueOrEnd');
        return char;
      case '}':
        close('object', 'keyOrEnd');
        return char;
      case ']':
        close('array', 'valueOrEnd');
        return char;
      case ':':
        finishScalar();
        if (expect !== 'colon') failed = true;
        expect = 'value';
        return char;
      case ',': {
        finishScalar();
        if (expect !== 'commaOrEnd') failed = true;
        const frame = top();
        if (frame?.kind === 'object') frame.key = null;
        expect = frame?.kind === 'object' ? 'key' : 'value';
        return char;
      }
      default:
        if (scalar === '' && !VALUE_POSITIONS.has(expect)) failed = true;
        scalar += char;
        return char;
    }
  };

  const write = (text: string) => {
    let out = '';
    let at = 0;
    while (at < text.length) {
      if (inString && stringRole === 'passed' && !escaped && unicodeLeft === 0) {
        const next = nextSpecial(text, at);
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
    if (!inString) finishScalar();
    const result = { tail, complete: !failed && !inString && frames.length === 0 && expect === 'done', rewritten };
    frames = [];
    expect = 'value';
    scalar = '';
    inString = false;
    escaped = false;
    unicodeLeft = 0;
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
