import { describe, expect, test } from 'bun:test';
import { IMAGE_JOB_LIFETIME_MS, readMediaJobEnd, readMediaJobStart, mediaJobUpdate } from './background-image';

const wire = (started: number) => ({ kind: 'image', id: 'image_1', sessionID: 'ses_1', status: 'running', path: '/tmp/a', model: 'p/m', time: { started } });

describe('background image jobs', () => {
  test('reads the job a settled call started, and nothing from other calls', () => {
    expect(readMediaJobStart({ jobID: 'image_1', path: '/tmp/a', model: 'p/m' })).toEqual({ kind: 'image', id: 'image_1', path: '/tmp/a', model: 'p/m' });
    expect(readMediaJobStart({ status: 'running', shellID: 'sh_1' })).toBeUndefined();
  });

  test('reads the end from the notice under either tool name', () => {
    const notice = (source: string) => ({ id: 'm', sessionID: 's', role: 'synthetic' as const, text: '', time: { created: 1 }, metadata: { source, jobID: 'image_1' } });
    expect(readMediaJobEnd(notice('experimental_image_generate'))).toBe('image_1');
    expect(readMediaJobEnd(notice('image_generate'))).toBe('image_1');
    expect(readMediaJobEnd(notice('generate_image'))).toBe('image_1');
    expect(readMediaJobEnd(notice('shell'))).toBeUndefined();
    expect(readMediaJobEnd(notice('generate_video'))).toBeUndefined();
  });

  test('a listed job past the image timeout counts as gone', () => {
    const now = 100 * IMAGE_JOB_LIFETIME_MS;
    expect(mediaJobUpdate(wire(now - 1000), now)?.job?.id).toBe('image_1');
    expect(mediaJobUpdate(wire(now - IMAGE_JOB_LIFETIME_MS - 1), now)?.job).toBeNull();
  });

  test('video starts work without a model and terminal events retire them', () => {
    const video = { ...wire(Date.now()), id: 'video_1', kind: 'video', model: undefined };
    expect(mediaJobUpdate(video)?.job?.kind).toBe('video');
    expect(mediaJobUpdate({ ...video, model: 'studio/m' })?.job?.model).toBe('studio/m');
    expect(mediaJobUpdate({ ...video, kind: 'image' })).toBeUndefined();
    expect(readMediaJobStart({ jobID: video.id, path: video.path })?.kind).toBe('video');
    for (const status of ['completed', 'cancelled', 'error']) {
      expect(mediaJobUpdate({ ...video, status })?.job).toBeNull();
    }
  });

  test('reconnecting keeps a video until the two-hour video deadline plus grace', () => {
    const video = { ...wire(100), kind: 'video', id: 'video_1' };
    expect(mediaJobUpdate(video, 120 * 60_000)?.job?.id).toBe('video_1');
    expect(mediaJobUpdate(video, 122 * 60_000)?.job).toBeNull();
  });
});
