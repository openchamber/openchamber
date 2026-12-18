import type { DictationModelState } from '@/hooks/useLocalSttModels';

const holosVoices = ['Тетяна', 'Микита', 'Олекса'];
const kokoroMultilingual = [
    { id: 0, label: 'Maple (af)' },
    { id: 1, label: 'Sol (af)' },
    { id: 2, label: 'Vale (bf)' },
    { id: 3, label: 'Xiaoxiao (zf)' },
    { id: 58, label: 'Yunxi (zm)' },
];

export function installedVoiceOptions({ id: modelId, description }: DictationModelState) {
    if (modelId === 'holos-uk-v1') {
        return holosVoices.map((name, speakerId) => ({ modelId, speakerId, label: `${name} · HolosTTS` }));
    }
    if (modelId === 'kokoro-multi-lang-v1_1') {
        return kokoroMultilingual.map(({ id: speakerId, label }) => ({ modelId, speakerId, label: `${label} · Kokoro zh/en` }));
    }
    return [{ modelId, speakerId: 0, label: description ?? modelId }];
}

export function holosPreview(speakerId: number) {
    return `Доброго дня, мене звати ${holosVoices[speakerId] ?? holosVoices[0]}. Ось як я звучу.`;
}
