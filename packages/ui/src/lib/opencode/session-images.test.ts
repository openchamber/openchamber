import { expect, spyOn, test } from 'bun:test';
import type { SessionAssetInfo } from '@opencode/client';
import { opencodeClient } from './client';
import { readGeneratedVideo, readSessionImages } from './session-images';

const directory = '/studio';
const client = opencodeClient.getScopedSdkClient(directory);
const sessionID = 'ses_1';
const time = { created: 10, updated: 11 };
const clip: SessionAssetInfo = {
  id: 'clip', sessionID, messageID: 'msg_clip', type: 'video', source: 'generated', key: 'clip',
  mime: 'video/mp4', durationMs: 62000, blobID: 'blob_1', time,
};
const frame: SessionAssetInfo = {
  id: 'frame', sessionID, messageID: 'msg_frame', type: 'image', source: 'written', key: 'frame',
  mime: 'image/png', environmentID: 'local', path: '/studio/frame.png', time,
};

test('counts both media types, keeps the newest message per key, and reads video bytes only on open', async () => {
  const list = spyOn(client.experimental.session, 'asset')
    .mockResolvedValueOnce({ data: [], cursor: {}, counts: { image: 1, video: 1, audio: 2, document: 0 } })
    .mockResolvedValueOnce({ data: [clip, frame], cursor: { next: 'older' } })
    .mockResolvedValueOnce({ data: [{ ...clip, messageID: 'msg_older' }, { ...frame, sessionID: 'other', key: 'other' }], cursor: {} });
  const bytes = spyOn(client.experimental.blob, 'content').mockResolvedValue(new Uint8Array([1, 2]));
  const { signal } = new AbortController();
  try {
    expect(await readSessionImages(directory, sessionID, false, signal)).toEqual({ count: 2, images: [] });
    expect(list.mock.calls[0][0]).toMatchObject({ type: ['image', 'video'], distinct: true, counts: true, limit: 1 });
    const page = await readSessionImages(directory, sessionID, true, signal);
    expect(page.count).toBe(2);
    expect(page.images[0]).toMatchObject({ type: 'video', durationMs: 62000, messageId: 'msg_clip' });
    expect(page.images[1].source).toMatchObject({ kind: 'path', path: frame.path });
    expect(bytes).not.toHaveBeenCalled();
    const source = page.images[0].source;
    if (source.kind !== 'bytes') throw new Error('Missing blob source');
    expect((await source.load(signal)).type).toBe('video/mp4');
    expect(bytes).toHaveBeenCalledTimes(1);
  } finally {
    list.mockRestore();
    bytes.mockRestore();
  }
});

test('rejects indexed HTML and SVG blobs before reading their bytes', async () => {
  const list = spyOn(client.experimental.session, 'asset').mockResolvedValue({
    data: [{ ...clip, mime: 'text/html' }, { ...frame, mime: 'image/svg+xml', blobID: 'blob_2' }], cursor: {},
  });
  const bytes = spyOn(client.experimental.blob, 'content').mockResolvedValue(new Uint8Array([1, 2]));
  const { signal } = new AbortController();
  try {
    const { images } = await readSessionImages(directory, sessionID, true, signal);
    expect(images).toHaveLength(2);
    for (const { source } of images) {
      if (source.kind !== 'bytes') throw new Error('Missing blob source');
      await expect(source.load(signal)).rejects.toThrow('Invalid media type');
    }
    expect(bytes).not.toHaveBeenCalled();
  } finally {
    bytes.mockRestore();
    list.mockRestore();
  }
});

test('a later reply keeps its message link but plays the generated temporary video from an older page', async () => {
  const path = '/tmp/videos/clip.mp4';
  const generated = { ...clip, blobID: undefined, environmentID: 'local', path };
  const reply = { ...generated, source: 'reply' as const, id: 'msg_reply:text:0:0', messageID: 'msg_reply' };
  const list = spyOn(client.experimental.session, 'asset')
    .mockResolvedValueOnce({ data: [reply], cursor: { next: 'older' } })
    .mockResolvedValueOnce({ data: [generated], cursor: {} });
  const message = spyOn(client.session.message, 'get').mockResolvedValue({
    id: generated.messageID, type: 'synthetic', text: '', time,
    metadata: { source: 'generate_video', state: 'completed', jobID: 'video_1', path },
  });
  const get = spyOn(client.experimental.generate.video, 'get').mockResolvedValue({
    id: 'video_1', status: 'completed', blobs: [{ type: 'video', id: 'blob_1', mime: clip.mime, bytes: 2, time, sessionID }],
  });
  const bytes = spyOn(client.experimental.blob, 'content').mockResolvedValue(new Uint8Array([1, 2]));
  const { signal } = new AbortController();
  try {
    const { images } = await readSessionImages(directory, sessionID, true, signal);
    expect(images).toHaveLength(1);
    expect(images[0].messageId).toBe(reply.messageID);
    expect(message).not.toHaveBeenCalled();
    const { source } = images[0];
    expect(source).toMatchObject({ kind: 'path', path, messageId: generated.messageID });
    expect((await source.load(signal)).type).toBe(clip.mime);
    expect(message.mock.calls[0][0]).toMatchObject({ sessionID, messageID: generated.messageID });
  } finally {
    bytes.mockRestore();
    get.mockRestore();
    message.mockRestore();
    list.mockRestore();
  }
});

test('a temporary video accepts only video blobs belonging to the requested session', async () => {
  const { signal } = new AbortController();
  const notice = { kind: 'video' as const, state: 'completed' as const, sessionID, messageID: 'msg_1', text: '', jobID: 'video_1', path: '/tmp/out.mp4' };
  const blob = { type: 'video' as const, id: 'blob_1', mime: 'video/mp4', bytes: 2, time, sessionID };
  const get = spyOn(client.experimental.generate.video, 'get')
    .mockResolvedValueOnce({ id: notice.jobID, status: 'completed', blobs: [blob] })
    .mockResolvedValueOnce({ id: notice.jobID, status: 'completed', blobs: [{ ...blob, sessionID: 'other' }] })
    .mockResolvedValueOnce({ id: notice.jobID, status: 'completed', blobs: [{ ...blob, mime: 'text/html' }] });
  const bytes = spyOn(client.experimental.blob, 'content').mockResolvedValue(new Uint8Array([1, 2]));
  try {
    expect((await readGeneratedVideo(directory, notice, signal)).size).toBe(2);
    await expect(readGeneratedVideo(directory, notice, signal)).rejects.toThrow('Missing video');
    await expect(readGeneratedVideo(directory, notice, signal)).rejects.toThrow('Invalid media type');
    expect(bytes).toHaveBeenCalledTimes(1);
  } finally {
    get.mockRestore();
    bytes.mockRestore();
  }
});

test('each clip of one job reads its own output, and none once a deleted blob shifts the order', async () => {
  const paths = ['/tmp/videos/cut.mp4', '/tmp/videos/cut-1.mp4'];
  const assets = paths.map((path, index): SessionAssetInfo => ({
    ...clip, id: `msg_clip:generated:${index}`, key: `file:local:${path}`, blobID: undefined, environmentID: 'local', path,
  }));
  const list = spyOn(client.experimental.session, 'asset').mockResolvedValue({ data: assets, cursor: {} });
  const message = spyOn(client.session.message, 'get').mockResolvedValue({
    id: clip.messageID, type: 'synthetic', time,
    text: `<background-result kind="video" id="video_1" state="completed">\nVideo request finished. Saved 2 videos: ${paths.join(', ')}.\n</background-result>`,
    metadata: { source: 'generate_video', state: 'completed', jobID: 'video_1', path: paths[0] },
  });
  const blobs = ['blob_1', 'blob_2'].map((id) => ({ type: 'video' as const, id, mime: clip.mime, bytes: 2, time, sessionID }));
  const get = spyOn(client.experimental.generate.video, 'get').mockResolvedValue({ id: 'video_1', status: 'completed', blobs });
  const bytes = spyOn(client.experimental.blob, 'content').mockResolvedValue(new Uint8Array([1, 2]));
  const { signal } = new AbortController();
  try {
    const { images } = await readSessionImages(directory, sessionID, true, signal);
    expect(images.map((item) => item.path)).toEqual(paths);
    for (const { source } of images) await source.load(signal);
    expect(bytes.mock.calls.map(([input]) => input.blobID)).toEqual(['blob_1', 'blob_2']);
    get.mockResolvedValue({ id: 'video_1', status: 'completed', blobs: [blobs[1]] });
    await expect(images[0].source.load(signal)).rejects.toThrow('Missing video');
    expect(bytes).toHaveBeenCalledTimes(2);
  } finally {
    bytes.mockRestore();
    get.mockRestore();
    message.mockRestore();
    list.mockRestore();
  }
});
