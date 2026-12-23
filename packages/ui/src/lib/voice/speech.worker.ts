import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import mjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import model from './silero-v5.1.2.onnx?url';

env.wasm.numThreads = 1;
env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.href).href, mjs: new URL(mjs, self.location.href).href };
const rate = new Tensor('int64', BigInt64Array.of(16000n), []);
let state = new Tensor('float32', new Float32Array(256), [2, 1, 128]);
const samples = new Float32Array(576);
let cursor = 64;
const ready = InferenceSession.create(model, { executionProviders: ['wasm'] });
const fail = () => self.postMessage('error');
void ready.then(() => self.postMessage('ready'), fail);

async function accept(chunk: Int16Array) {
    const session = await ready;
    for (const sample of chunk) {
        samples[cursor++] = sample / 32768;
        if (cursor !== samples.length) continue;
        const { output, stateN } = await session.run({ input: new Tensor('float32', samples, [1, 576]), sr: rate, state });
        if (!(stateN.data instanceof Float32Array)) throw new Error('Invalid speech detector state');
        state = new Tensor('float32', stateN.data, [2, 1, 128]);
        self.postMessage({ probability: Number(output.data[0]), frame: Int16Array.from(samples.subarray(64), n => n * 32768) });
        samples.copyWithin(0, 512);
        cursor = 64;
    }
    self.postMessage('consumed');
}

let pending = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<Int16Array | 'finish'>) => {
    pending = pending.then(async () => {
        if (data !== 'finish') return accept(data);
        if (cursor > 64) await accept(new Int16Array(samples.length - cursor));
        self.postMessage('finished');
    }).catch(fail);
};
