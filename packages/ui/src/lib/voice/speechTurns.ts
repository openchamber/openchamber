const END_OF_TURN_FRAMES = Math.ceil(3000 / 32);

export function conversationVocabulary(sentence: string) {
    const terms = sentence.slice(-600).replaceAll('\u0301', '').normalize('NFC').toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
    return [...new Set(terms.reverse().filter(term => /^[а-щьюяєіїґa-z]{5,24}$/u.test(term)))].slice(0, 12).join(' ');
}

export function speechTurns(onStart: () => void, onTurn: (samples: Int16Array) => void) {
    let frames: Int16Array[] = [];
    let speech = 0;
    let silence = 0;
    let speaking = false;
    let leadFrames = Math.ceil(2000 / 32);
    return (frame: Int16Array, probability: number, hold = false) => {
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
        if (frames.length > 60 * 16000 / 512 * 5) throw new Error('Speech exceeds five minutes');
        if (hold || silence < END_OF_TURN_FRAMES) return;
        const pcm = new Int16Array((frames.length - silence + 6) * 512);
        for (let i = 0; i < pcm.length / 512; i++) pcm.set(frames[i], i * 512);
        frames = [];
        leadFrames = 14;
        speaking = false;
        silence = 0;
        speech = 0;
        onTurn(pcm);
    };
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
