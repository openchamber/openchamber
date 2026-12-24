import type { DownscaleReply, DownscaleRequest } from './downscale';
import { DownscaleError, downscaleBitrates, downscaleCodecs, downscaleDimensions, encodeWithinLimit, stripTrackLabels } from './downscalePolicy';

const reply = (message: DownscaleReply) => self.postMessage(message);

async function compress({ file, target }: DownscaleRequest) {
    if (!globalThis.VideoEncoder || !globalThis.VideoDecoder) {
        throw new DownscaleError('unsupported');
    }
    const {
        Input, BlobSource, MP4, QTFF, WEBM, MATROSKA, canEncodeVideo, canEncodeAudio, Quality,
        Conversion, Output, BufferTarget, Mp4OutputFormat, WebMOutputFormat,
    } = await import('mediabunny').catch(() => { throw new DownscaleError('failed'); });
    const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF, WEBM, MATROSKA] });
    try {
        if (!await input.canRead()) throw new DownscaleError('decode');
        const video = await input.getPrimaryVideoTrack();
        const audio = await input.getPrimaryAudioTrack();
        if (audio && (!globalThis.AudioEncoder || !globalThis.AudioDecoder)) {
            throw new DownscaleError('unsupported');
        }
        if (!video || !await video.canDecode() || (audio && !await audio.canDecode())) throw new DownscaleError('decode');
        const tracks = audio ? [video, audio] : [video];
        const duration = await input.computeDuration(tracks) - Math.max(0, await input.getFirstTimestamp(tracks));
        const rates = downscaleBitrates(target.bytes, duration, Boolean(audio));
        const size = downscaleDimensions(await video.getDisplayWidth(), await video.getDisplayHeight(), target.resolution);
        const { averagePacketRate } = await video.computePacketStats(120);
        const frameRate = Math.min(30, averagePacketRate || 30);
        const audioOptions = audio ? { numberOfChannels: 1, sampleRate: 48_000, quality: new Quality({ bitrate: rates.audio }) } : undefined;
        const codecs = await downscaleCodecs(
            (codec) => canEncodeVideo(codec, { ...size, frameRate, quality: new Quality({ bitrate: rates.video }) }),
            audioOptions && ((codec) => canEncodeAudio(codec, audioOptions)),
        );
        const mp4 = codecs.container === 'mp4';
        return await encodeWithinLimit(rates.video, async (bitrate, pass) => {
            const buffer = new BufferTarget();
            const output = new Output({
                target: buffer,
                format: mp4 ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(),
            });
            const conversion = await Conversion.init({
                input, output, tracks: 'primary', copy: false, tags: {}, showWarnings: false,
                video: { ...size, fit: 'contain', frameRate, codec: codecs.video, quality: new Quality({ bitrate }) },
                audio: audioOptions && { ...audioOptions, codec: codecs.audio },
            });
            if (!conversion.isValid || conversion.discardedTracks.length) throw new DownscaleError('unsupported');
            stripTrackLabels(output.tracks);
            let bytes = 0;
            let percent = -1;
            buffer.on('write', ({ end }) => {
                if (bytes <= target.bytes && end > target.bytes) void conversion.cancel();
                bytes = Math.max(bytes, end);
            });
            conversion.onProgress = (fraction) => {
                const next = Math.min(99, Math.floor(fraction * 100));
                if (next <= percent) return;
                percent = next;
                reply({ progress: { phase: pass === 1 ? 'encoding' : 'retry', fraction: percent / 100, bytes } });
            };
            try {
                await conversion.execute();
            } catch (error) {
                if (bytes > target.bytes) return null;
                throw error;
            }
            if (!buffer.buffer) throw new DownscaleError('failed');
            if (buffer.buffer.byteLength > target.bytes) return null;
            return new File([buffer.buffer], `${file.name.replace(/\.[^.]+$/, '')}-compressed.${codecs.container}`, {
                type: `video/${codecs.container}`,
            });
        });
    } finally {
        input.dispose();
    }
}

self.onmessage = async ({ data }: MessageEvent<DownscaleRequest>) => {
    try {
        reply({ file: await compress(data) });
    } catch (error) {
        reply({ error: error instanceof DownscaleError ? error.reason : 'failed' });
    }
};
