import { expect, test } from 'bun:test';
import { canDownscaleVideo, downscaleVideo } from './downscale';
import { downscaleBitrates, downscaleCodecs, downscaleDimensions, downscaleTarget, encodeWithinLimit, stripTrackLabels } from './downscalePolicy';

const MiB = 1024 * 1024;
const upload = 100 * MiB;
const direct = 20 * MiB;
const clip = (size: number) => ({ type: 'video/mp4', name: 'clip.mp4', size });

test('only videos over the selected limit get a choice, with upload taking precedence', () => {
    expect(downscaleTarget(clip(direct), upload, direct)).toBeNull();
    expect(downscaleTarget(clip(direct + 1), upload, direct)).toEqual({ bytes: direct, resolution: 720 });
    expect(downscaleTarget(clip(upload), upload, direct)?.resolution).toBe(720);
    expect(downscaleTarget(clip(upload), upload)).toBeNull();
    expect(downscaleTarget(clip(upload + 1), upload, direct)).toEqual({ bytes: upload, resolution: 1080 });
    expect(downscaleTarget({ ...clip(upload + 1), type: '', name: 'phone.MOV' }, upload)?.resolution).toBe(1080);
    expect(downscaleTarget({ ...clip(upload + 1), type: 'audio/mp4' }, upload, direct)).toBeNull();
});

test('the 85% budget reserves mono audio, with no audio charge for silent clips', () => {
    expect(downscaleBitrates(20 * MiB, 60, true)).toEqual({ video: 2_296_772, audio: 80_000 });
    expect(downscaleBitrates(20 * MiB, 60, false)).toEqual({ video: 2_376_772, audio: 0 });
    expect(downscaleBitrates(1_000_000, 17, false).video).toBe(400_000);
    expect(() => downscaleBitrates(1_000_000, 17, true)).toThrow('tooLong');
    expect(() => downscaleBitrates(upload, 3600, false)).toThrow('tooLong');
    expect(() => downscaleBitrates(upload, 0, false)).toThrow('decode');
});

test('landscape and portrait clips fit the selected frame without enlarging a small source', () => {
    expect(downscaleDimensions(3840, 2160, 1080)).toEqual({ width: 1920, height: 1080 });
    expect(downscaleDimensions(2160, 3840, 720)).toEqual({ width: 720, height: 1280 });
    expect(downscaleDimensions(641, 481, 720)).toEqual({ width: 640, height: 480 });
});

test('video and audio lose their source labels without changing playback metadata', () => {
    const tracks = [
        { metadata: { name: 'Project 12', frameRate: 30 } },
        { metadata: { name: 'Meeting audio', languageCode: 'eng' } },
    ];
    stripTrackLabels(tracks);
    expect(tracks.map((track) => track.metadata)).toEqual([{ frameRate: 30 }, {}]);
});

test('browsers without AAC use VP9 and Opus together, while silent MP4 needs no audio encoder', async () => {
    const video = async () => true;
    expect(await downscaleCodecs(video, async (codec) => codec === 'opus'))
        .toEqual({ container: 'webm', video: 'vp9', audio: 'opus' });
    expect(await downscaleCodecs(video, async () => true)).toEqual({ container: 'mp4', video: 'avc', audio: 'aac' });
    expect((await downscaleCodecs(video)).container).toBe('mp4');
    await expect(downscaleCodecs(video, async () => false)).rejects.toThrow('unsupported');
    await expect(downscaleCodecs(async () => false)).rejects.toThrow('unsupported');
});

test('VBR overshoot retries once at a lower bitrate and stops at the quality floor', async () => {
    const file = new File(['data'], 'compressed.webm');
    const rates: number[] = [];
    expect(await encodeWithinLimit(500_000, async (rate, pass) => {
        rates.push(rate);
        return pass === 1 ? null : file;
    })).toBe(file);
    expect(rates).toEqual([500_000, 400_000]);
    const failed: number[] = [];
    await expect(encodeWithinLimit(2_000_000, async (rate) => {
        failed.push(rate);
        return null;
    })).rejects.toThrow('tooLarge');
    expect(failed).toEqual([2_000_000, 1_500_000]);
});

test('the native adapter cannot return oversized or canceled output to the composer', async () => {
    const controller = new AbortController();
    const options = {
        file: new File(['input'], 'clip.mov'), target: { bytes: 4, resolution: 720 as const },
        signal: controller.signal, onProgress: () => {},
    };
    const native = async () => options.file;
    expect(canDownscaleVideo(native)).toBe(true);
    await expect(downscaleVideo(options, native)).rejects.toThrow('tooLarge');
    await expect(downscaleVideo(options, async () => {
        controller.abort();
        return new File(['out'], 'clip.mp4');
    })).rejects.toBeInstanceOf(DOMException);
});
