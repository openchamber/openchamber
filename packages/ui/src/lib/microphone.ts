const SILENT_SECONDS = 1;

let processingSilencesMicrophone = false;

export const stopTracks = (stream: MediaStream | null): void => {
    stream?.getTracks().forEach((track) => {
        try {
            track.stop();
        } catch {
            // no-op
        }
    });
};

const open = (processing: boolean): Promise<MediaStream> => navigator.mediaDevices.getUserMedia({
    audio: {
        channelCount: 1,
        echoCancellation: processing,
        noiseSuppression: processing,
        autoGainControl: processing,
    },
});

export const openMicrophone = (): Promise<MediaStream> => open(!processingSilencesMicrophone);

interface SilenceRescueOptions {
    stream: MediaStream;
    sampleRate: number;
    onStream: (streamOrReopening: MediaStream | null) => void;
    onLost: () => void;
}

export interface SilenceRescue {
    hear: (samples: Float32Array) => void;
    stop: () => void;
}

export const rescueSilentMicrophone = ({ stream, sampleRate, onStream, onLost }: SilenceRescueOptions): SilenceRescue => {
    let current: MediaStream | null = stream;
    let trying: 'processed' | 'raw' | null = /Android/i.test(navigator.userAgent) && !processingSilencesMicrophone
        ? 'processed'
        : null;
    let silentSamples = 0;
    let stopped = false;

    const reopen = async (next: 'raw' | null) => {
        const silent = current;
        current = null;
        trying = next;
        silentSamples = 0;
        onStream(null);
        stopTracks(silent);
        try {
            const opened = await open(next !== 'raw').catch((error) => {
                if (stopped || next !== 'raw') throw error;
                trying = null;
                return open(true);
            });
            if (stopped) {
                stopTracks(opened);
                return;
            }
            current = opened;
            onStream(opened);
        } catch {
            if (!stopped) onLost();
        }
    };

    return {
        hear: (samples) => {
            if (!trying || !current || stopped) return;
            if (samples.some((sample) => sample !== 0)) {
                if (trying === 'raw') processingSilencesMicrophone = true;
                trying = null;
                return;
            }
            if (current.getAudioTracks().some((track) => track.muted)) return;
            silentSamples += samples.length;
            if (silentSamples >= sampleRate * SILENT_SECONDS) void reopen(trying === 'processed' ? 'raw' : null);
        },
        stop: () => {
            stopped = true;
        },
    };
};
