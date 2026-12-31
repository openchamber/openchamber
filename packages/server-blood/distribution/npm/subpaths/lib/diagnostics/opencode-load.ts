import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/diagnostics/opencode-load.js';
import type { ProcessEntry } from './contracts.js';

const summarize = binding<typeof API.summarizeOpenCodeTree>('frame.tree');
export const summarizeOpenCodeTree: typeof API.summarizeOpenCodeTree = (table, root, owner = process.pid) =>
  summarize(table, root, owner);
export const parseProcessTable: typeof API.parseProcessTable = text => {
  const rows = new Map<number, ProcessEntry>();
  for (const line of text.split('\n')) {
    const values = /^(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/.exec(line.trim());
    if (values?.[4]) rows.set(Number(values[1]), { ppid: Number(values[2]), rssKb: Number(values[3]), command: values[4] });
  }
  return rows;
};
async function ps() {
  const result = await promisify(execFile)('ps', ['-A', '-o', 'pid=,ppid=,rss=,comm='], { timeout: 4000, maxBuffer: 8388608 });
  return result.stdout;
}
export const readOpenCodeLoad: typeof API.readOpenCodeLoad = async options => {
  const { buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl = fetch, platform = process.platform, listProcesses = ps } = options;
  const read = async (route: string) => {
    const response = await fetchImpl(buildOpenCodeUrl(route, ''), {
      headers: getOpenCodeAuthHeaders(), signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    if (route === '/api/debug/location') return Array.isArray(payload) ? payload.length : null;
    return payload && typeof payload === 'object' && 'pid' in payload && typeof payload.pid === 'number' &&
      Number.isInteger(payload.pid) ? payload.pid : null;
  };
  const [locations, pid] = await Promise.all([read('/api/debug/location').catch(() => null), read('/api/info').catch(() => null)]);
  let processes = null;
  if (pid !== null && platform !== 'win32') {
    try { processes = summarizeOpenCodeTree(parseProcessTable(await listProcesses()), pid); } catch { processes = null; }
  }
  return { locations, processes };
};
