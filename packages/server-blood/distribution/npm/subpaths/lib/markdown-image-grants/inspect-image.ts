import { constants } from 'node:fs';
import { binding } from '../../native.js';
import { hasProperties } from '../shared/object-guards.js';
import type { LocalImageInspectionOptions as Options, LocalImageInspection } from '../../../contracts/lib/markdown-image-grants/inspect-image.js';
export type { LocalImageInspectionOptions, LocalImageInspection } from '../../../contracts/lib/markdown-image-grants/inspect-image.js';

const classify = binding<(source: string, root: string, path: Options['path']) => 'within' | 'outside' | 'foreign'>('media.classify');
const signed = binding<(header: Buffer, video: boolean) => boolean>('media.signature');
const video = /\.(?:mp4|m4v|mov|webm)$/i;
function parse(source: string) {
  if (/^file:\/\//i.test(source)) {
    try {
      const url = new URL(source);
      if (url.protocol !== 'file:' || (url.host && url.host !== 'localhost')) return '';
      return decodeURIComponent(url.pathname).replace(/^\/(?=[A-Za-z]:\/)/, '');
    } catch { return ''; }
  }
  const raw = source.split(/[?#]/, 1)[0] ?? '';
  try { return decodeURIComponent(raw); } catch { return raw; }
}
export async function inspectLocalImage({ source, directory, fsPromises: fs, path }: Options): Promise<LocalImageInspection> {
  const parsed = parse(source);
  if (!parsed) return { status: 'error' };
  const target = path.isAbsolute(parsed) ? parsed : path.resolve(directory, parsed);
  const root = path.resolve(directory);
  const location = classify(target, root, path);
  if (location === 'foreign') return { status: 'error' };
  const outsideWorkspace = location === 'outside';
  try {
    const [base, canonical] = await Promise.all([fs.realpath(root), fs.realpath(target)]);
    if (!outsideWorkspace && classify(canonical, base, path) !== 'within') return { status: 'error' };
    const handle = await fs.open(canonical, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const movie = video.test(target);
      if (movie !== video.test(canonical)) return { status: 'error' };
      const stats = await handle.stat();
      if (!stats.isFile() || stats.size > (movie ? 1073741824 : 10485760)) return { status: 'error' };
      const bytes = Buffer.alloc(12);
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
      if (!signed(bytes.subarray(0, bytesRead), movie)) return { status: 'error' };
      return { status: 'ready', path: outsideWorkspace ? canonical : path.resolve(target), outsideWorkspace, size: stats.size };
    } finally { await handle.close(); }
  } catch (error) {
    if (hasProperties(error)) {
      if (error.code === 'ENOENT') return { status: 'missing' };
      if (error.code === 'EPERM' || error.code === 'EACCES' || error.code === 'ELOOP') return { status: 'error' };
    }
    throw error;
  }
}
