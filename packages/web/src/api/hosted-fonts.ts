import { z } from 'zod';

import type { HostedFontsAPI } from '@openchamber/ui/lib/api/hosted-fonts';
import { runtimeFetch } from '@openchamber/ui/lib/runtime-fetch';

const ENDPOINT = '/api/appearance/fonts';
const ID = /^[a-f0-9]{32}$/;

const hostedFontSchema = z.object({
  id: z.string().regex(ID),
  name: z.string().min(1),
  family: z.string().min(1),
  format: z.enum(['woff2', 'woff', 'ttf', 'otf']),
  size: z.number().int().positive(),
  uploadedAt: z.number().int().positive(),
});
const hostedFontListSchema = z.object({
  fonts: z.array(hostedFontSchema),
});
const hostedFontUploadSchema = z.object({ font: hostedFontSchema });
const hostedFontDeleteSchema = z.object({ removed: z.boolean() });
const errorSchema = z.object({ error: z.string().min(1) });

const errorMessage = async (response: Response, fallback: string) => {
  const parsed = errorSchema.safeParse(await response.json().catch(() => null));
  return parsed.success ? parsed.data.error : fallback;
};

interface WebHostedFontsOptions {
  fetcher?: typeof runtimeFetch;
}

export const createWebHostedFontsAPI = ({ fetcher = runtimeFetch }: WebHostedFontsOptions = {}): HostedFontsAPI => ({
  async list() {
    const response = await fetcher(ENDPOINT, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(await errorMessage(response, 'Failed to load hosted fonts'));
    const payload = hostedFontListSchema.parse(await response.json());
    return { status: 'available', ...payload };
  },

  async upload(file, options) {
    const response = await fetcher(ENDPOINT, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/octet-stream',
        'x-openchamber-font-name': encodeURIComponent(file.name),
      },
      body: file,
      onUploadProgress: options?.onProgress,
    });
    if (!response.ok) throw new Error(await errorMessage(response, 'Failed to upload font'));
    return hostedFontUploadSchema.parse(await response.json()).font;
  },

  async read(id) {
    if (!ID.test(id)) return { status: 'not-found' };
    const response = await fetcher(`${ENDPOINT}/${id}/file`, { headers: { Accept: 'application/octet-stream' } });
    if (response.status === 404) return { status: 'not-found' };
    if (!response.ok) throw new Error(await errorMessage(response, 'Failed to load hosted font'));
    return {
      status: 'ok',
      bytes: await response.arrayBuffer(),
      mime: response.headers.get('Content-Type')?.split(';', 1)[0] || 'application/octet-stream',
    };
  },

  async remove(id) {
    if (!ID.test(id)) return { removed: false };
    const response = await fetcher(`${ENDPOINT}/${id}`, { method: 'DELETE', headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(await errorMessage(response, 'Failed to delete hosted font'));
    return hostedFontDeleteSchema.parse(await response.json());
  },
});
