import { StringDecoder } from 'node:string_decoder';
import type { spawn, ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import type path from 'node:path';
import { binding } from '../../native.js';
import type { ContentSearchOptions, ContentMatch, ContentSearchResult } from '../../../contracts/lib/fs/content-search.js';

export const CONTENT_SEARCH_DEFAULT_LIMIT = 200;
export const CONTENT_SEARCH_MAX_LIMIT = 500;
export const CONTENT_SEARCH_MAX_QUERY_LENGTH = 1024;
const args = binding<(options: ContentSearchOptions) => string[]>('fs.searchArgs');
const failure = binding<(stderr: string, code: string) => ContentSearchResult>('fs.failure');
type Range = { start: number; end: number };
const preview = binding<(bytes: Buffer, ranges: Range[], text: string, indent: number) =>
  Pick<ContentMatch, 'column' | 'text' | 'ranges' | 'cutStart'>>('fs.preview');

function bytes(field: { text?: unknown; bytes?: unknown } | null) {
  if (typeof field?.text === 'string') return Buffer.from(field.text);
  if (typeof field?.bytes === 'string') return Buffer.from(field.bytes, 'base64');
  return null;
}

interface Options {
  path: Pick<typeof path, 'join' | 'sep'>;
  spawn: typeof spawn;
  resolveRipgrepBinary(): Promise<string | null>;
  deadlineMs?: number;
}

export function createContentSearchRuntime({ path, spawn, resolveRipgrepBinary, deadlineMs = 30_000 }: Options) {
  async function searchFileContents(cwd: string, options: ContentSearchOptions): Promise<ContentSearchResult> {
    const root = options.resultRoot || cwd;
    const binary = await resolveRipgrepBinary();
    if (!binary) return { status: 'unavailable' };
    const { signal } = options;
    if (signal?.aborted) return { status: 'aborted' };
    const limit = Math.min(CONTENT_SEARCH_MAX_LIMIT, Math.max(1, options.limit ?? CONTENT_SEARCH_DEFAULT_LIMIT));
    return new Promise(resolve => {
      let child: ChildProcessByStdio<null, Readable, Readable>;
      try {
        child = spawn(binary, args(options), { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (error) {
        return resolve({ status: 'failed', message: error instanceof Error ? error.message : String(error) });
      }
      const matches: ContentMatch[] = [];
      const decoder = new StringDecoder();
      let pending: string[] = [];
      let stderr = '';
      let stopped: 'deadline' | 'limit' | 'abort' | null = null;
      let done = false;
      function stop(reason: 'deadline' | 'limit' | 'abort') {
        if (stopped || done) return;
        stopped = reason;
        child.kill();
      }
      const abort = () => stop('abort');
      signal?.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(() => stop('deadline'), deadlineMs);
      timer.unref?.();
      function finish(result: ContentSearchResult) {
        if (done) return;
        done = true;
        signal?.removeEventListener('abort', abort);
        clearTimeout(timer);
        resolve(result);
      }
      function consume(line: string) {
        if (!line || stopped || done) return;
        let event;
        try { event = JSON.parse(line); } catch { return; }
        if (event?.type !== 'match') return;
        const data = event.data;
        if (!Number.isInteger(data?.line_number) || data.line_number < 1 || !Array.isArray(data.submatches)) return;
        const ranges = data.submatches.filter((r: Range) => Number.isInteger(r?.start) && Number.isInteger(r?.end));
        const buffer = bytes(data.lines);
        let relativePath = bytes(data.path)?.toString().replace(/^\.[\\/]/, '');
        if (!relativePath || !buffer || !ranges.length) return;
        if (path.sep === '\\') relativePath = relativePath.replaceAll('\\', '/');
        const text = buffer.toString().replace(/\r?\n$/, '');
        matches.push({
          path: path.join(root, relativePath), relativePath, line: data.line_number,
          ...preview(buffer, ranges, text, text.length - text.trimStart().length),
        });
        if (matches.length >= limit) stop('limit');
      }
      child.stdout.on('data', (chunk: Buffer) => {
        const lines = decoder.write(chunk).split('\n');
        for (const part of lines.slice(0, -1)) {
          pending.push(part);
          consume(pending.join(''));
          pending = [];
        }
        pending.push(lines.at(-1) ?? '');
      });
      child.stderr.on('data', (chunk: Buffer) => {
        if (stderr.length < 65536) stderr += chunk.toString('utf8', 0, 65536 - stderr.length);
      });
      child.on('error', error => finish({ status: 'failed', message: error.message }));
      child.on('close', code => {
        if (stopped === 'abort') return finish({ status: 'aborted' });
        consume(pending.join('') + decoder.end());
        matches.sort((a, b) => a.relativePath === b.relativePath ? a.line - b.line : a.relativePath < b.relativePath ? -1 : 1);
        finish(stopped || code === 0 || code === 1 || matches.length
          ? { status: 'ok', matches, stopped } : failure(stderr, String(code)));
      });
    });
  }
  return { searchFileContents };
}
