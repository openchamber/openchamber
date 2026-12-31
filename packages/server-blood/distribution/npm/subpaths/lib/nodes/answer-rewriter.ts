import { Transform } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { binding } from '../../native.js';
import type { AnswerPath } from '../../../contracts/lib/nodes/answer-rewriter.js';
export type { AnswerPath };

export const MAX_CAPTURED_LENGTH = 65536;
export const UNREADABLE_LINE_CODE = 'node_answer_unreadable';
type Rewrite = (value: string) => string;
const scalar = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)$/;
function decode(raw: string): string | null {
  try { return JSON.parse(`"${raw}"`); } catch { return null; }
}
function record(limit: number) {
  return { limit, frames: [], role: '', expect: 'value', raw: '', scalar: '', escaped: false, failed: false,
    unicode: 0, length: 0, rewritten: null, content: false };
}
const write = binding<(state: ReturnType<typeof record>, text: string, paths: readonly AnswerPath[],
  rewrite: Rewrite, parse: typeof decode, scalar: RegExp) => string>('spaces.rewriteFields');
function stream(paths: readonly AnswerPath[], rewrite: Rewrite, limit: number, warn?: () => void) {
  let state = record(limit);
  const decoder = new StringDecoder();
  function finish() {
    const tail = state.role === 'capture' ? `"${state.raw}` : '';
    const done = state.scalar ? scalar.test(state.scalar) : state.expect === 'done';
    const unreadable = state.content && (!done || state.failed || state.role || state.frames.length);
    const directory = state.rewritten;
    state = record(limit);
    if (!unreadable) return tail;
    warn?.();
    warn = undefined;
    if (directory === null) return tail;
    const error = "The machine's answer for this folder could not be read.";
    return `${tail}\n${JSON.stringify({ directory, error, code: UNREADABLE_LINE_CODE })}`;
  }
  const lines = Boolean(warn);
  function take(text: string) {
    if (!lines) return write(state, text, paths, rewrite, decode, scalar);
    const pieces = text.split('\n');
    let output = '';
    for (const [index, piece] of pieces.entries()) {
      if (piece.trim()) state.content = true;
      output += write(state, piece, paths, rewrite, decode, scalar);
      if (index + 1 < pieces.length) output += `${finish()}\n`;
    }
    return output;
  }
  return new Transform({
    transform(chunk, _encoding, done) { done(null, take(decoder.write(chunk))); },
    flush(done) { done(null, take(decoder.end()) + finish()); },
  });
}
export function createAnswerRewriter(paths: readonly AnswerPath[], rewrite: Rewrite) {
  return stream(paths, rewrite, Infinity);
}
export function createLineRewriter(paths: readonly AnswerPath[], rewrite: Rewrite, onUnreadable: () => void, maxCaptured = MAX_CAPTURED_LENGTH) {
  return stream(paths, rewrite, maxCaptured, onUnreadable);
}
