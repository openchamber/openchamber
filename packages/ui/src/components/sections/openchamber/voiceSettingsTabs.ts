import { create } from 'zustand';

type VoiceTab = 'voice' | 'recognition' | 'speech';
export const useVoiceTab = create<{ tab: VoiceTab; setTab: (tab: VoiceTab) => void }>(set => ({
    tab: 'voice',
    setTab: tab => set({ tab }),
}));

export function useVoiceDetail(active: boolean) {
    return useVoiceTab(({ tab }) => !active || tab === 'voice' ? null
        : tab === 'recognition' ? 'settings.voice.page.section.speechRecognition' : 'settings.voice.page.assistant');
}

export function voiceTabForTarget(id: string): VoiceTab | null {
    if (!id.startsWith('voice.')) return null;
    if (id.startsWith('voice.stt-') || id === 'voice.speech-recognition' || id === 'voice.opencode-transcription-model') return 'recognition';
    if (id.startsWith('voice.tts-') || id === 'voice.opencode-speech-model') return 'speech';
    return 'voice';
}
