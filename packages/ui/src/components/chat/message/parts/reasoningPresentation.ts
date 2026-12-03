import { isInvisibleText } from '@/lib/invisibleText';
import { markdownToPlainText, PLAIN_TEXT_SOURCE_CHARS } from '@/lib/markdownText';

const TEXT_CLASS = '!text-[length:var(--text-meta)] !leading-5 sm:!leading-6 tracking-normal';
export const REASONING_TITLE_CLASS = `typography-meta font-normal ${TEXT_CLASS}`;
export const REASONING_DESCRIPTION_CLASS = `typography-meta ${TEXT_CLASS}`;

export function getReasoningText(part: { text?: string; content?: string }): string {
    const text = part.text || part.content || '';
    if (typeof text !== 'string' || isInvisibleText(text)) return '';
    return text.split('\n')
        .map((line) => line.replace(/^>\s?/, '').trimEnd())
        .filter((line) => !isInvisibleText(line))
        .join('\n')
        .trim();
}

const SUMMARY_MAX_CHARS = 400;

export function getReasoningSummary(text: string): string {
    const cutShort = text.length > PLAIN_TEXT_SOURCE_CHARS;
    const source = cutShort ? text.slice(0, PLAIN_TEXT_SOURCE_CHARS) : text;
    const flat = markdownToPlainText(source);
    if (flat.length <= SUMMARY_MAX_CHARS) return cutShort && flat ? `${flat}…` : flat;
    const cut = flat.lastIndexOf(' ', SUMMARY_MAX_CHARS);
    return `${flat.substring(0, cut > 0 ? cut : SUMMARY_MAX_CHARS).trimEnd()}…`;
}

const cleanReasoningLine = (line: string): string | null => {
    const cleaned = line.replace(/^>\s?/, '').trimEnd();
    return isInvisibleText(cleaned) ? null : cleaned;
};

export function createReasoningTextReader(): (part: { text?: string; content?: string }) => string {
    let raw = '';
    let done = '';
    let doneStart = 0;
    return (part) => {
        const text = part.text || part.content || '';
        if (typeof text !== 'string') return '';
        if (!text.startsWith(raw)) {
            raw = '';
            done = '';
            doneStart = 0;
        }
        raw = text;
        let lineEnd = raw.indexOf('\n', doneStart);
        while (lineEnd !== -1) {
            const line = cleanReasoningLine(raw.slice(doneStart, lineEnd));
            if (line !== null) done = done ? `${done}\n${line}` : line;
            doneStart = lineEnd + 1;
            lineEnd = raw.indexOf('\n', doneStart);
        }
        const tail = cleanReasoningLine(raw.slice(doneStart));
        return (tail === null ? done : done ? `${done}\n${tail}` : tail).trim();
    };
}
