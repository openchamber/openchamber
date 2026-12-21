import { describe, expect, test } from 'bun:test';

import { ensureLineTerminalPunctuation, sanitizeForTTS } from './summarize';

describe('sanitizeForTTS', () => {
    test('keeps Ukrainian measurement ranges distinct from negative values', () => {
        expect(sanitizeForTTS('Потрібно 3 -5 мс.')).toBe('Потрібно три-п’ять мілісекунд.');
        expect(sanitizeForTTS('Потрібно 2 - 3 мс.')).toBe('Потрібно дві-три мілісекунди.');
        expect(sanitizeForTTS('Зміна: -5%.')).toBe('Зміна: мінус п’ять відсотків.');
    });

    test('reads Ukrainian technical prose without reading fenced code', () => {
        expect(sanitizeForTTS('Перевірю HolosTTS і ONNX на CPU твого M5 зі `Speaker_84` за 3 мс.'))
            .toBe('Перевірю Голос-ті-ті-ес і онікс на сі-пі-ю твого ем-п’ять зі спікер вісімдесят чотири за три мілісекунди.');
        expect(sanitizeForTTS('Готові 22%.\n```CPU```\nЩе 12 мс.')).toBe('Готові двадцять два відсотки.\nЩе дванадцять мілісекунд.');
        expect(sanitizeForTTS('Дата зміни: 18.12.2026.')).toBe('Дата зміни: вісімнадцяте грудня дві тисячі двадцять шостого року.');
        expect(sanitizeForTTS('Версія 2.6.1, приріст 3,5%.')).toBe('Версія два крапка шість крапка один, приріст три кома п’ять відсотка.');
        expect(sanitizeForTTS('Звук із частотою 22 050 Гц.')).toBe('Звук із частотою двадцять дві тисячі п’ятдесят герців.');
    });

    test('keeps English acronyms and product names in Latin letters in Chinese prose', () => {
        expect(sanitizeForTTS('可以用 API 调用 TTS 服务，HTTP 和 SQL 由 OpenAI 提供支持。'))
            .toBe('可以用 API 调用 TTS 服务，HTTP 和 SQL 由 OpenAI 提供支持。');
        expect(sanitizeForTTS('MCP 和 GitHub 在 M5 上，JSON 占 22%。')).toBe('MCP 和 GitHub 在 M-五 上，JSON 占 百分之 二十二。');
        expect(sanitizeForTTS('Android 需要 16 GB RAM。')).toBe('安卓 需要 十六 吉字节 内存。');
    });

    test('uses the local voice for a bare selection and the prose language for a reply', () => {
        expect(sanitizeForTTS('Die CPU braucht 1,5 ms.')).toContain('eins Komma fünf Millisekunden');
        expect(sanitizeForTTS('Время составляет 3 ms.')).toContain('три миллисекунды');
        expect(sanitizeForTTS('ב-2026-12-18')).toBe(`ב-${sanitizeForTTS('2026-12-18', 'piper-he_IL-voice')}`);
        expect(sanitizeForTTS('CPU M5', 'piper-uk_UA-oleksa-high')).toBe('сі-пі-ю ем-п’ять');
        expect(sanitizeForTTS('CPU M5', 'holos-uk-v1')).toBe('сі-пі-ю ем-п’ять');
        expect(sanitizeForTTS('CPU on M5 at 12%', 'piper-uk_UA-oleksa-high')).toContain('twelve percent');
    expect(sanitizeForTTS('Перевір CPU на M5.', 'kokoro-en-v0_19')).toBe('Перевір сі-пі-ю на ем-п’ять.');
        expect(sanitizeForTTS('Дата зміни: 18/12/2026.')).toBe('Дата зміни: вісімнадцяте грудня дві тисячі двадцять шостого року.');
    });

    test('strips markdown but keeps line structure', () => {
        const text = [
            '## What is Qwen Speech',
            '',
            'Some **bold** text with `inline code`.',
        ].join('\n');
        expect(sanitizeForTTS(text)).toBe('What is Qwen Speech\nSome bold text with inline code.');
    });

    test('collapses blank lines and horizontal whitespace runs', () => {
        expect(sanitizeForTTS('a\n\n\nb   c\t\td')).toBe('a\nb c d');
        expect(sanitizeForTTS('a \n\n b')).toBe('a\nb');
    });

    test('normalizes CRLF line breaks', () => {
        expect(sanitizeForTTS('first line\r\nsecond line')).toBe('first line\nsecond line');
    });
});

describe('ensureLineTerminalPunctuation', () => {
    test('appends a period to lines ending with a letter or digit', () => {
        expect(ensureLineTerminalPunctuation('Заголовок без точки\nSecond line')).toBe(
            'Заголовок без точки.\nSecond line.',
        );
        expect(ensureLineTerminalPunctuation('Проверил 3')).toBe('Проверил 3.');
    });

    test('leaves lines with terminal punctuation or closers unchanged', () => {
        const text = ['Готово.', 'Правда?', 'Список:', '(скобка)', '«цитата»', 'слово,'].join('\n');
        expect(ensureLineTerminalPunctuation(text)).toBe(text);
    });

    test('preserves blank lines between punctuated lines', () => {
        expect(ensureLineTerminalPunctuation('a\n\nb')).toBe('a.\n\nb.');
    });
});
