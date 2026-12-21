import { z } from 'zod';

import { runtimeFetch } from '@/lib/runtime-fetch';
import { readAssetBlob } from '@/lib/runtime-asset';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export const uploadTicketSchema = z.object({
  token: z.string().min(1),
  files: z.array(z.object({ name: z.string().min(1), size: z.number().int().nonnegative() })).min(1).max(10),
});

export type UploadTicket = z.infer<typeof uploadTicketSchema>;

type StagedFile = { name: string; base64: string };

const toBase64 = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    const url = String(reader.result ?? '');
    resolve(url.slice(url.indexOf(',') + 1));
  };
  reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
  reader.readAsDataURL(blob);
});

export const stageBrowserUpload = async (
  ticket: UploadTicket,
  stage: (files: StagedFile[]) => Promise<string[]>,
  directory?: string,
): Promise<string[]> => {
  const staged: StagedFile[] = [];
  if (ticket.files.reduce((sum, file) => sum + file.size, 0) > MAX_UPLOAD_BYTES) throw new Error('The upload exceeds 25 MB.');
  const signal = new AbortController().signal;
  for (const [index, file] of ticket.files.entries()) {
    const response = await runtimeFetch(`/api/browser-control/uploads/${encodeURIComponent(ticket.token)}/${index}`, { directory });
    if (!response.ok) throw new Error(`Could not fetch ${file.name} for the upload (HTTP ${response.status})`);
    const blob = await readAssetBlob(response, file.size, signal);
    if (blob.size !== file.size) throw new Error(`Incomplete upload: ${file.name}`);
    staged.push({ name: file.name, base64: await toBase64(blob) });
  }
  return stage(staged);
};
