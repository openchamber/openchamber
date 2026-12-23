export const held = () => {
    let release = (_response: Response) => {};
    const answer = new Promise<Response>((resolve) => { release = resolve; });
    return { answer: () => answer, release: (response: Response) => release(response) };
};

export const gestureGatedAudio = () => {
    const speech = new Float32Array([0.5]);
    let activated = false;
    class Source {
        buffer: Float32Array | null = null;
        onended: (() => void) | null = null;
        constructor(private readonly context: { state: AudioContextState }) {}
        connect() {}
        start() {
            if (this.context.state === 'running' && this.buffer === speech) audio.played += 1;
            queueMicrotask(() => this.onended?.());
        }
    }
    const audio = {
        played: 0,
        tap: (action: () => void) => {
            activated = true;
            action();
            activated = false;
        },
        AudioContext: class {
            state: AudioContextState = 'suspended';
            destination = {};
            async resume() {
                if (!activated) throw new DOMException('User gesture required', 'NotAllowedError');
                this.state = 'running';
            }
            createBuffer() { return new Float32Array(1); }
            async decodeAudioData() { return speech; }
            createGain() { return { gain: { value: 1 }, connect() {} }; }
            createBufferSource() { return new Source(this); }
        },
    };
    return audio;
};
