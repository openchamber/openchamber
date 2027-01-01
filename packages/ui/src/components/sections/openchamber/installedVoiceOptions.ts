import type { DictationModelState } from '@/hooks/useLocalSttModels';

const holosVoices = ['Тетяна', 'Микита', 'Олекса'];
const kokoroEnglish = ['Alloy (af)', 'Bella (af)', 'Nicole (af)', 'Sarah (af)', 'Sky (af)', 'Adam (am)',
    'Michael (am)', 'Emma (bf)', 'Isabella (bf)', 'George (bm)', 'Lewis (bm)'];
// external: https://huggingface.co/csukuangfj/kokoro-multi-lang-v1_1 The bank orders numbered speakers by gender.
const female = new Set('001 002 003 004 005 006 007 008 017 018 019 021 022 023 024 026 027 028 032 036 038 039 040 042 043 044 046 047 048 049 051 059 060 067 070 071 072 073 074 075 076 077 078 079 083 084 085 086 087 088 090 092 093 094 099'.split(' '));
const kokoroMultilingual = ['af_maple', 'af_sol', 'bf_vale'];
for (const prefix of ['zf', 'zm']) {
    for (let i = 1; i <= 100; i++) {
        const id = String(i).padStart(3, '0');
        if (female.has(id) === (prefix === 'zf')) kokoroMultilingual.push(`${prefix}_${id}`);
    }
}
const languages = new Map(Object.entries({ a: 'en-US', b: 'en-GB', e: 'es', f: 'fr', h: 'hi', i: 'it', j: 'ja', p: 'pt-BR', z: 'zh' }));
export const previews = new Map(Object.entries({
    uk: 'Я знайшов проблему. Відкрити файл?',
    de: 'Ich habe das Problem gefunden. Soll ich die Datei öffnen?',
    ru: 'Я нашёл проблему. Открыть файл?',
    pl: 'Znalazłem problem. Otworzyć plik?',
    cs: 'Našel jsem problém. Mám soubor otevřít?',
    tr: 'Sorunu buldum. Dosyayı açayım mı?',
    sv: 'Jag hittade problemet. Ska jag öppna filen?',
    nl: 'Ik heb het probleem gevonden. Zal ik het bestand openen?',
    ar: 'وجدت المشكلة. هل أفتح الملف؟',
    el: 'Βρήκα το πρόβλημα. Να ανοίξω το αρχείο;',
    he: 'מצאתי את הבעיה. לפתוח את הקובץ?',
    th: 'พบปัญหาแล้ว ให้เปิดไฟล์ไหม',
    bg: 'Открих проблема. Да отворя ли файла?',
    da: 'Jeg har fundet problemet. Skal jeg åbne filen?',
    et: 'Leidsin probleemi. Kas avan faili?',
    fi: 'Löysin ongelman. Avaanko tiedoston?',
    hr: 'Pronašao sam problem. Želiš li da otvorim datoteku?',
    hu: 'Megtaláltam a problémát. Megnyissam a fájlt?',
    id: 'Saya menemukan masalahnya. Apakah saya perlu membuka berkas ini?',
    lt: 'Radau problemą. Ar atidaryti failą?',
    lv: 'Atradu problēmu. Vai atvērt failu?',
    ro: 'Am găsit problema. Să deschid fișierul?',
    sk: 'Našiel som problém. Mám otvoriť súbor?',
    sl: 'Našel sem težavo. Naj odprem datoteko?',
    vi: 'Tôi đã tìm thấy vấn đề. Bạn có muốn tôi mở tệp không?',
    en: 'I found the problem. Should I open the file?',
    es: 'Ya encontré el problema. ¿Quieres que abra el archivo?',
    fr: 'J’ai trouvé le problème. Tu veux que j’ouvre le fichier ?',
    hi: 'मुझे समस्या मिल गई है। क्या मैं फ़ाइल खोलूँ?',
    te: 'సమస్యను గుర్తించాను. ఫైల్ తెరవాలా?',
    it: 'Ho trovato il problema. Vuoi che apra il file?',
    ja: '原因がわかりました。ファイルを開きましょうか？',
    pt: 'Encontrei o problema. Quer que eu abra o arquivo?',
    zh: '我找到问题了。要我打开文件吗？',
    ko: '문제를 찾았어요. 파일을 열까요?',
}));

export type LocalSpeechModel = DictationModelState;
export type VoiceOption = { modelId: string; speakerId: number; label: string; sample?: string | undefined; language?: string };

export function installedVoiceOptions({ id: modelId, description, speakers }: LocalSpeechModel, locale: string): VoiceOption[] {
    if (modelId === 'kokoro-en-v0_19') {
        return kokoroEnglish.map((name, speakerId) => ({ modelId, speakerId, label: `${name} · Kokoro 0.19`, sample: previews.get('en') }));
    }
    if (modelId === 'holos-uk-v1') {
        return holosVoices.map((name, speakerId) => ({ modelId, speakerId, label: `${name} · HolosTTS` }));
    }
    if (modelId === 'zonos3-mini') {
        const display = new Intl.DisplayNames([locale], { type: 'language' });
        return (speakers ?? []).map((id, speakerId) => {
            const lang = id.match(/_([a-z]{2})(?:-|_)/)?.[1] ?? 'en';
            const name = id.replaceAll('_', ' ');
            const label = `${name} · ZONOS3-Mini · ${display.of(lang) ?? lang}`;
            return { modelId, speakerId, label, language: lang, sample: previews.get(lang) };
        });
    }
    if (modelId === 'kokoro-multi-lang-v1_1' || modelId === 'kokoro-v1_0') {
        const legacy = modelId === 'kokoro-multi-lang-v1_1';
        const display = new Intl.DisplayNames([locale], { type: 'language' });
        return (legacy ? kokoroMultilingual : speakers ?? []).map((id, speakerId) => {
            const lang = languages.get(id.charAt(0)) ?? 'en';
            const name = id.slice(3, 4).toUpperCase() + id.slice(4);
            const label = `${name} · Kokoro ${legacy ? '1.1' : '1.0'} · ${display.of(lang)}`;
            return { modelId, speakerId, label, language: lang.slice(0, 2), sample: previews.get(lang.slice(0, 2)) };
        });
    }
    if (speakers?.length) {
        return speakers.map((name, speakerId) => {
            const label = `${name.replaceAll('_', ' ')} · ${modelId === 'supertonic-3' ? 'Supertonic 3' : 'Qwen3-TTS'}`;
            const lang = name === 'Ono_Anna' ? 'ja' : name === 'Sohee' ? 'ko' : speakerId > 1 ? 'zh' : 'en';
            return { modelId, speakerId, label, sample: modelId === 'supertonic-3' ? undefined : previews.get(lang) };
        });
    }
    return [{ modelId, speakerId: 0, label: description ?? modelId }];
}

export function holosPreview(speakerId: number) {
    return `Доброго дня, мене звати ${holosVoices[speakerId] ?? holosVoices[0]}. Ось як я звучу.`;
}
