import { binding } from '../../native.js';
import { isRecord } from '../shared/guards.js';
import { LFS_DISCOVERY_LIMITS, scanLfsPushObjects } from './lfs-discovery.js';
type Scan = typeof import('../../../contracts/lib/git/lfs-publication-scan.js').scanLfsPublication;
const tips = binding<(text: string, known?: string[]) => string[]>('git.publicationTips');
export const scanLfsPublication: Scan = async (source, query, list) => {
  const { maxFilesBytes, maxBatchBytes } = LFS_DISCOVERY_LIMITS;
  const scan = async (exclude: string[]) => {
    const input = Buffer.from([source, ...exclude.map(id => `^${id}`), ''].join('\n'));
    const objects = await query(['rev-list', '--objects', '--no-object-names', '--stdin'], input, maxFilesBytes);
    return scanLfsPushObjects(objects, (args, data) => query(args, data ?? Buffer.alloc(0), maxBatchBytes));
  };
  try { return await scan([]); }
  catch (cause) {
    if (!isRecord(cause) || cause.code !== 'LFS_DISCOVERY_LIMIT_EXCEEDED') throw cause;
    let listing: string;
    try { listing = await list(); }
    catch (error) {
      if (isRecord(error) && (error.cancelled === true || error.timedOut === true ||
        error.code === 'CANCELLED' || error.code === 'TIMEOUT' || error.code === 'UNKNOWN')) throw error;
      throw cause;
    }
    const known = tips(listing);
    if (!known.length) throw cause;
    const metadata = await query(['cat-file', '--batch-check'], Buffer.from(`${known.join('\n')}\n`), maxFilesBytes);
    const present = tips(String(metadata), known);
    if (!present.length) throw cause;
    return scan(present);
  }
};
