import { describe, expect, test } from 'bun:test';
import { writeTempFiles } from './temp-files';

describe('writeTempFiles', () => {
  test('passes a File and lazy Blob straight to the writer alongside legacy bytes', async () => {
    const file = new File(['hello'], 'clip.mp4');
    const blob = new Blob(['data']);
    const bytes = new Uint8Array([1, 2]);
    const seen: (Blob | Uint8Array)[] = [];
    await writeTempFiles('/tmp', [
      { filename: file.name, bytes: file },
      { filename: 'copy.bin', bytes: async () => blob },
      { filename: 'old.txt', bytes: async () => bytes },
    ], () => {}, async (path, payload) => {
      seen.push(payload);
      return path;
    });
    expect(seen[0]).toBe(file);
    expect(seen[1]).toBe(blob);
    expect(seen[2]).toBe(bytes);
  });

  test('aborting a write stops the batch before another file is read', async () => {
    const controller = new AbortController();
    let read = false;
    const writing = writeTempFiles('/tmp', [
      { filename: 'clip.mp4', bytes: new Blob(['video']) },
      { filename: 'next.txt', bytes: async () => { read = true; return new Uint8Array(); } },
    ], () => {}, async () => {
      controller.abort();
      throw controller.signal.reason;
    }, controller.signal);
    await expect(writing).rejects.toThrow();
    expect(read).toBe(false);
  });

  test('a name Windows cannot hold is written with those characters replaced, under the name it was given', async () => {
    const written: string[] = [];
    const results = await writeTempFiles('C:\\Temp\\', [{ filename: 'plan<final>?.docx', bytes: new Uint8Array([1]) }], () => {}, async (path) => {
      written.push(path);
      return path;
    });
    expect(written).toHaveLength(1);
    expect(written[0]?.startsWith('C:\\Temp/openchamber/')).toBe(true);
    expect(written[0]?.endsWith('/plan_final__.docx')).toBe(true);
    expect(results).toEqual([{ filename: 'plan<final>?.docx', path: written[0] }]);
  });
});
