import { createReadStream } from 'node:fs';
import { patchLinePath } from '../git/patch-paths.js';
import { binding } from '../../native.js';

type Scan = { file: string | null; header: boolean; paths: string[] };
const scan = binding<(state: Scan, lines: string[], path: typeof patchLinePath) => void>('spaces.patch');

export async function conflictedPaths(patch: string) {
  const state: Scan = { file: null, header: false, paths: [] };
  let tail = '';
  for await (const chunk of createReadStream(patch, 'utf8')) {
    const lines = (tail + chunk).split('\n');
    tail = lines.pop() ?? '';
    scan(state, lines, patchLinePath);
  }
  scan(state, [tail], patchLinePath);
  return state.paths;
}
