import { afterEach, describe, expect, it, vi } from 'vitest';

const runtimeFetchMock = vi.fn();

afterEach(() => {
  runtimeFetchMock.mockReset();
});

const font = {
  id: '1234567890abcdef1234567890abcdef',
  name: 'Demo Mono.woff2',
  family: 'Demo Mono',
  format: 'woff2',
  size: 16,
  uploadedAt: 1234,
};

describe('web hosted fonts API', () => {
  it('lists, uploads, reads and removes fonts through authenticated runtime fetch', async () => {
    const { createWebHostedFontsAPI } = await import('./hosted-fonts');
    const api = createWebHostedFontsAPI({ fetcher: runtimeFetchMock });

    runtimeFetchMock.mockResolvedValueOnce(Response.json({ fonts: [font] }));
    await expect(api.list()).resolves.toEqual({ status: 'available', fonts: [font] });
    expect(runtimeFetchMock).toHaveBeenLastCalledWith('/api/appearance/fonts', { headers: { Accept: 'application/json' } });

    const file = new File([new Uint8Array([0x77, 0x4f, 0x46, 0x32])], font.name, { type: 'font/woff2' });
    const progress = vi.fn();
    runtimeFetchMock.mockResolvedValueOnce(Response.json({ font }, { status: 201 }));
    await expect(api.upload(file, { onProgress: progress })).resolves.toEqual(font);
    expect(runtimeFetchMock).toHaveBeenLastCalledWith('/api/appearance/fonts', expect.objectContaining({
      method: 'POST',
      body: file,
      headers: expect.objectContaining({
        'Content-Type': 'application/octet-stream',
        'x-openchamber-font-name': 'Demo%20Mono.woff2',
      }),
      onUploadProgress: progress,
    }));

    runtimeFetchMock.mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'font/woff2' } }));
    const read = await api.read(font.id);
    expect(read.status).toBe('ok');
    if (read.status === 'ok') {
      expect([...new Uint8Array(read.bytes)]).toEqual([1, 2, 3]);
      expect(read.mime).toBe('font/woff2');
    }
    expect(runtimeFetchMock.mock.calls.at(-1)?.[0]).toBe(`/api/appearance/fonts/${font.id}/file`);
    expect(String(runtimeFetchMock.mock.calls.at(-1)?.[0])).not.toContain('token');

    runtimeFetchMock.mockResolvedValueOnce(Response.json({ removed: true }));
    await expect(api.remove(font.id)).resolves.toEqual({ removed: true });
    expect(runtimeFetchMock).toHaveBeenLastCalledWith(`/api/appearance/fonts/${font.id}`, {
      method: 'DELETE', headers: { Accept: 'application/json' },
    });
  });

  it('distinguishes missing bytes and rejects malformed authoritative lists', async () => {
    const { createWebHostedFontsAPI } = await import('./hosted-fonts');
    const api = createWebHostedFontsAPI({ fetcher: runtimeFetchMock });
    runtimeFetchMock.mockResolvedValueOnce(Response.json({ error: 'missing' }, { status: 404 }));
    await expect(api.read(font.id)).resolves.toEqual({ status: 'not-found' });

    runtimeFetchMock.mockResolvedValueOnce(Response.json({ fonts: [{}] }));
    await expect(api.list()).rejects.toThrow();
  });
});
