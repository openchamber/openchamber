const MIN_VIDEO_BITRATE = 400_000;

export type DownscaleTarget = { bytes: number; resolution: 720 | 1080 };

export function downscaleTarget(
    file: Pick<File, 'name' | 'type' | 'size'>,
    uploadLimit: number,
    directLimit?: number,
): DownscaleTarget | null {
    const unknownType = !file.type || file.type === 'application/octet-stream';
    if (!file.type.startsWith('video/') && !(unknownType && /\.(avi|m4v|mkv|mov|mp4|mpeg|mpg|webm)$/i.test(file.name))) return null;
    if (file.size > uploadLimit) return { bytes: uploadLimit, resolution: 1080 };
    return directLimit !== undefined && file.size > directLimit ? { bytes: directLimit, resolution: 720 } : null;
}

export class DownscaleError extends Error {
    constructor(readonly reason: 'unsupported' | 'decode' | 'tooLong' | 'tooLarge' | 'failed') {
        super(reason);
    }
}

export function downscaleBitrates(targetBytes: number, seconds: number, hasAudio: boolean) {
    if (!Number.isFinite(seconds) || seconds <= 0) throw new DownscaleError('decode');
    const audio = hasAudio ? 80_000 : 0;
    const video = Math.floor(0.85 * targetBytes * 8 / seconds) - audio;
    if (video < MIN_VIDEO_BITRATE) throw new DownscaleError('tooLong');
    return { video, audio };
}

export function downscaleDimensions(width: number, height: number, resolution: number) {
    const scale = Math.min(1, resolution / Math.min(width, height), resolution * 16 / 9 / Math.max(width, height));
    const even = (value: number) => Math.max(2, Math.floor(value * scale / 2) * 2);
    return { width: even(width), height: even(height) };
}

export function stripTrackLabels(tracks: readonly { metadata: { name?: string; languageCode?: string } }[]) {
    for (const { metadata } of tracks) {
        delete metadata.name;
        delete metadata.languageCode;
    }
}

export async function downscaleCodecs(
    canVideo: (codec: 'avc' | 'vp9') => Promise<boolean>,
    canAudio?: (codec: 'aac' | 'opus') => Promise<boolean>,
) {
    if ((!canAudio || await canAudio('aac')) && await canVideo('avc')) {
        return { container: 'mp4', video: 'avc', audio: 'aac' } as const;
    }
    if ((!canAudio || await canAudio('opus')) && await canVideo('vp9')) {
        return { container: 'webm', video: 'vp9', audio: 'opus' } as const;
    }
    throw new DownscaleError('unsupported');
}

export async function encodeWithinLimit(
    videoBitrate: number,
    encode: (bitrate: number, pass: 1 | 2) => Promise<File | null>,
): Promise<File> {
    const first = await encode(videoBitrate, 1);
    if (first) return first;
    const tighter = Math.max(MIN_VIDEO_BITRATE, Math.floor(videoBitrate * 0.75));
    if (tighter < videoBitrate) {
        const second = await encode(tighter, 2);
        if (second) return second;
    }
    throw new DownscaleError('tooLarge');
}
