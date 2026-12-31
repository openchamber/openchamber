import { binding } from '../../native.js';
import type { Response } from '../shared/http-contracts.js';

const headers = binding<(res: Response, mime: string | null, name?: string, download?: boolean) => void>('fs.headers');
export function setPreviewHeaders(res: Response) { headers(res, null); }
export function setRawFileHeaders(res: Response, mime: string, name: string, download: boolean) {
  headers(res, mime, name, download);
}
