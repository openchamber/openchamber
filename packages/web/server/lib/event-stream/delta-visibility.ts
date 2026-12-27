import type { JsonObject, JsonValue } from './contracts.js';
import { isJsonObject, isString } from './guards.js';

const BLOCK_HOLD_MAX_CHARS = 1500;
const LINE_HOLD_MAX_CHARS = 320;
const TOOL_PATH_SCAN_CHARS = 4096;
const MAX_TRACKED_PARTS = 512;

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const BLOCK_START = /^(?:\s*(?:[-*+]|\d+[.)])\s| {0,3}#{1,6}\s)/;
const TITLE = /^ {0,3}(?:#{1,6}\s|(?:\*\*|__)[^*_].*(?:\*\*|__):?\s*$)/;
const TOOL_PATH = /"(?:path|filePath|file_path)"\s*:\s*"(?:[^"\\]|\\.)*"/;

export type DeltaVisibility = 'now' | 'held' | 'reasoning';

interface TextPart {
  kind: 'text';
  line: string;
  lineMarked: boolean;
  fence: string | null;
  sinceBlock: number;
  blockLines: number;
  titleBlock: boolean;
}

type TrackedPart = TextPart | { kind: 'tool'; raw: string | null } | { kind: 'reasoning' };

const newTextPart = (): TextPart => ({
  kind: 'text', line: '', lineMarked: false, fence: null, sinceBlock: 0, blockLines: 0, titleBlock: false,
});

const closeBlock = (part: TextPart, openLineChars = 0) => {
  if (part.blockLines > 0 && !part.titleBlock) part.sinceBlock = openLineChars;
  part.blockLines = 0;
  part.titleBlock = false;
};

const markLineStart = (part: TextPart): boolean => {
  if (part.fence || part.lineMarked || !BLOCK_START.test(part.line)) return false;
  part.lineMarked = true;
  closeBlock(part, part.line.length);
  return true;
};

const endLine = (part: TextPart): boolean => {
  const { line } = part;
  const marker = FENCE.exec(line)?.[1] ?? null;
  let closed = false;
  if (part.fence) {
    if (marker && marker[0] === part.fence[0] && marker.length >= part.fence.length && line.trim() === marker) {
      part.fence = null;
      part.titleBlock = false;
      closeBlock(part);
      closed = true;
    }
  } else if (marker) {
    part.fence = marker;
    part.titleBlock = false;
    part.blockLines += 1;
  } else if (line.trim().length === 0) {
    closeBlock(part);
    closed = true;
  } else {
    part.titleBlock = part.blockLines === 0 && TITLE.test(line);
    part.blockLines += 1;
  }
  part.line = '';
  part.lineMarked = false;
  return closed;
};

const readText = (part: TextPart, delta: string): boolean => {
  let shows = false;
  const pastHold = part.sinceBlock > BLOCK_HOLD_MAX_CHARS;
  const pieces = delta.split('\n');
  pieces.forEach((piece, index) => {
    part.line += piece;
    part.sinceBlock += piece.length;
    if (markLineStart(part)) shows = true;
    if (index === pieces.length - 1) return;
    part.sinceBlock += 1;
    if (endLine(part)) shows = true;
  });
  if (part.sinceBlock <= BLOCK_HOLD_MAX_CHARS) return shows;
  return shows || !pastHold || pieces.length > 1 || part.line.length > LINE_HOLD_MAX_CHARS;
};

const partKeyOf = (data: JsonObject) =>
  isString(data.assistantMessageID) ? `${data.assistantMessageID}\0${String(data.id ?? data.ordinal ?? '')}` : null;

export const createDeltaVisibility = () => {
  const parts = new Map<string, TrackedPart>();

  const track = (key: string, part: TrackedPart) => {
    parts.set(key, part);
    if (parts.size <= MAX_TRACKED_PARTS) return;
    const oldest = parts.keys().next().value;
    if (oldest !== undefined) parts.delete(oldest);
  };

  return (payload: JsonValue): DeltaVisibility => {
    if (!isJsonObject(payload) || !isString(payload.type) || !isJsonObject(payload.data)) return 'now';
    const match = /^session\.(text|reasoning|tool\.input)\.(started|delta|ended)$/.exec(payload.type);
    if (!match) return 'now';
    const [, kind, phase] = match;
    const partKey = partKeyOf(payload.data);
    if (!partKey) return 'now';
    const key = `${kind}\0${partKey}`;
    if (phase === 'started') {
      track(key, kind === 'text' ? newTextPart() : kind === 'reasoning' ? { kind: 'reasoning' } : { kind: 'tool', raw: '' });
      return 'now';
    }
    const part = parts.get(key);
    if (phase === 'ended') {
      parts.delete(key);
      return 'now';
    }
    const { delta } = payload.data;
    if (kind === 'reasoning') return 'reasoning';
    if (!part || !isString(delta)) return 'now';
    if (part.kind === 'text') return readText(part, delta) ? 'now' : 'held';
    if (part.kind !== 'tool' || part.raw === null) return 'held';
    part.raw = (part.raw + delta).slice(0, TOOL_PATH_SCAN_CHARS);
    const found = delta.includes('"') && TOOL_PATH.test(part.raw);
    if (found || part.raw.length >= TOOL_PATH_SCAN_CHARS) part.raw = null;
    return found ? 'now' : 'held';
  };
};
