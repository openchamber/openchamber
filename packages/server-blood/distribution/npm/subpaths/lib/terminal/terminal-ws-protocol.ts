import { gzipSync } from 'node:zlib';

export const TERMINAL_WS_PATH = '/api/terminal/ws';
export const TERMINAL_WS_CONTROL_TAG_JSON = 1;
export const TERMINAL_WS_CONTROL_TAG_GZIP_JSON = 2;
export const TERMINAL_WS_MAX_PAYLOAD_BYTES = 65536;

export function parseRequestPathname(url?: string | null) {
  if (typeof url !== 'string' || !url) return '';
  try {
    return new URL(url, 'http://localhost').pathname;
  } catch {
    return '';
  }
}

type Chunk = ArrayBuffer | Uint8Array;
function bufferOf(value: Chunk) {
  if (Buffer.isBuffer(value)) return value;
  return value instanceof ArrayBuffer ? Buffer.from(value) : Buffer.from(value);
}

export function normalizeTerminalWsMessageToBuffer(message: Chunk | Chunk[]) {
  return Array.isArray(message) ? Buffer.concat(message.map(bufferOf)) : bufferOf(message);
}

export function readTerminalWsControlFrame(message?: Chunk | Chunk[] | null) {
  if (!message) return null;
  const bytes = normalizeTerminalWsMessageToBuffer(message);
  if (bytes[0] !== TERMINAL_WS_CONTROL_TAG_JSON || bytes.length < 2) return null;
  try {
    const value: unknown = JSON.parse(bytes.toString('utf8', 1));
    return typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

export function createTerminalWsControlFrame(payload: unknown, { gzip = false } = {}) {
  const bytes = Buffer.from(JSON.stringify(payload));
  const compress = gzip && bytes.length >= 4096;
  const tag = compress ? TERMINAL_WS_CONTROL_TAG_GZIP_JSON : TERMINAL_WS_CONTROL_TAG_JSON;
  return Buffer.concat([Buffer.of(tag), compress ? gzipSync(bytes) : bytes]);
}
