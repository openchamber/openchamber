import { create } from 'zustand';
import { z } from 'zod';

const language = z.string().regex(/^[a-z]{2,3}$/);
const preferences = z.object({
    local: z.array(z.object({ language, model: z.string(), speakerId: z.number().int().nonnegative() })),
    say: z.array(z.object({ language, voice: z.string() })),
});
type Preferences = z.infer<typeof preferences>;
const storageKey = 'openchamber.languageVoices.v1';

function read(): Preferences {
    try {
        const stored = typeof window !== 'undefined' && window.localStorage.getItem(storageKey);
        if (stored) return preferences.parse(JSON.parse(stored));
    } catch {
        return { local: [], say: [] };
    }
    return { local: [], say: [] };
}

export const useLanguageVoices = create<Preferences>(() => read());

export function saveLanguageVoice(provider: keyof Preferences, code: string, choice?: { modelId: string; speakerId: number } | string) {
    const state = useLanguageVoices.getState();
    const next = { ...state };
    if (provider === 'local') {
        next.local = state.local.filter(entry => entry.language !== code);
        if (typeof choice === 'object') next.local.push({ language: code, model: choice.modelId, speakerId: choice.speakerId });
    } else {
        next.say = state.say.filter(entry => entry.language !== code);
        if (typeof choice === 'string') next.say.push({ language: code, voice: choice });
    }
    useLanguageVoices.setState(next);
    try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
        return;
    }
}

export function languageVoiceRequest(provider: keyof Preferences, mode?: string) {
    const choices = useLanguageVoices.getState()[provider];
    return mode === 'auto' && choices.length ? { languageVoices: choices } : {};
}
