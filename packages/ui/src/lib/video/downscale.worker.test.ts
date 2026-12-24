import { afterEach, beforeEach, expect, test } from 'bun:test';
import type { DownscaleReply, DownscaleRequest } from './downscale';

type WorkerScope = { onmessage: ((event: { data: DownscaleRequest }) => Promise<void>) | null };

const names = ['self', 'postMessage', 'onmessage', 'VideoEncoder', 'VideoDecoder'];
const previous = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
const scope: WorkerScope & { postMessage: (reply: DownscaleReply) => void } = {
    onmessage: null,
    postMessage: (reply) => { replies.push(reply); },
};
let replies: DownscaleReply[] = [];

beforeEach(async () => {
    replies = [];
    for (const [name, value] of Object.entries({ self: scope, VideoEncoder: class {}, VideoDecoder: class {} })) {
        Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    }
    await import('./downscale.worker');
});

afterEach(() => {
    for (const [name, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
    }
});

const compress = async (file: File) => {
    await scope.onmessage?.({ data: { file, target: { bytes: 1024, resolution: 720 } } });
    return replies;
};

test('a container the worker cannot read is reported as undecodable', async () => {
    expect(await compress(new File([new Uint8Array(4096)], 'clip.avi'))).toEqual([{ error: 'decode' }]);
});

test('an unexpected error is not blamed on the clip format', async () => {
    const file = new File([new Uint8Array(4096)], 'clip.mp4');
    Object.defineProperty(file, 'slice', { value: () => { throw new Error('read failed'); } });
    expect(await compress(file)).toEqual([{ error: 'failed' }]);
});
