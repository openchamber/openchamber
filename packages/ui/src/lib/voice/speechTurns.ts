const END_OF_TURN_FRAMES = Math.ceil(3000 / 32);
const STREAM_START_FRAMES = Math.ceil(30000 / 32);
const STREAM_CHUNK_FRAMES = Math.ceil(1000 / 32);

export function conversationVocabulary(sentence: string) {
    const terms = sentence.slice(-600).replaceAll('\u0301', '').normalize('NFC').toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
    return [...new Set(terms.reverse().filter(term => /^[а-щьюяєіїґa-z]{5,24}$/u.test(term)))].slice(0, 12).join(' ');
}

export function speechTurns(onStart: () => void, onTurn: (samples: Int16Array, final: boolean) => void) {
    let frames: Int16Array[] = [];
    let speech = 0;
    let silence = 0;
    let speaking = false;
    let leadFrames = Math.ceil(2000 / 32);
    let streaming = false;
    function flush(final = true) {
        if (!speaking) return;
        const pcm = new Int16Array((frames.length - (final ? Math.max(0, silence - 6) : 0)) * 512);
        for (let i = 0; i < pcm.length / 512; i++) pcm.set(frames[i], i * 512);
        frames = [];
        streaming = !final;
        if (final) {
            leadFrames = 14;
            speaking = false;
            silence = 0;
            speech = 0;
        }
        onTurn(pcm, final);
    }
    function accept(frame: Int16Array, probability: number, hold = false) {
        frames.push(frame);
        if (!speaking && frames.length > leadFrames) frames.shift();
        if (probability >= (speaking ? 0.38 : 0.65)) {
            silence = 0;
            speech++;
            if (!speaking && speech >= 3) {
                speaking = true;
                onStart();
            }
        } else if (speaking) {
            silence++;
        } else {
            speech = 0;
        }
        if (!speaking) return;
        if (!hold && silence >= END_OF_TURN_FRAMES) flush();
        else if (frames.length >= (streaming ? STREAM_CHUNK_FRAMES : STREAM_START_FRAMES) && !silence) flush(false);
    }
    return Object.assign(accept, { finish: () => flush() });
}

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export function resemblesPlayback(transcript: string, spoken: string) {
    const input = words(transcript);
    const output = words(spoken);
    if (!input.length) return true;
    if (!output.length) return false;
    return output.some((_, start) => {
        let matches = 0;
        for (let i = 0; i < input.length; i++) if (input[i] === output[start + i]) matches++;
        return matches >= Math.ceil(input.length * 0.8);
    });
}
