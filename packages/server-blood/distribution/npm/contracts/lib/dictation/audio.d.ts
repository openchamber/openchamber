export declare function parsePcmRateFromFormat(format: string, fallback?: number | null): number | null;
export declare function toInt16Samples(pcm16le: Buffer): Int16Array<ArrayBufferLike>;
export declare function pcm16lePeakAbs(pcm16le: Buffer): number;
export declare function pcm16leFrameRms(pcm16le: Buffer, frameSamples: number): number[];
export declare function pcm16leToFloat32(pcm16le: Buffer, gain?: number): Float32Array<ArrayBuffer>;
export declare function appendPcmChunk(chunks: Buffer[], chunk: Buffer): void;
export declare function pcm16ToWav(pcm: Buffer | readonly Buffer[], sampleRate: number): Buffer<ArrayBuffer>;
export declare class Pcm16MonoResampler {
    step: number;
    pos: number;
    carrySample: number | null | undefined;
    constructor({ inputRate, outputRate }: {
        inputRate: number;
        outputRate: number;
    });
    processChunk(pcm16le: Buffer): Buffer<ArrayBuffer>;
}
