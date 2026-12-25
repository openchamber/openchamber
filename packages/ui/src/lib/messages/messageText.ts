import type { Part } from '@/lib/opencode/model';

type TextLikePart = Part & { text?: string; content?: string };

export const assistantTextSegments = (parts: Part[]): string[] => parts
    .filter((part): part is TextLikePart => part?.type === 'text')
    .map((part) => (part.text || part.content || '').trim())
    .filter((text) => text.length > 0);

export const flattenAssistantTextParts = (parts: Part[]): string => assistantTextSegments(parts).join('\n\n');

export const suggestPlanTitleFromText = (text: string): string => {
    const normalized = text
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line.trim())
        .find((line) => line.length > 0) || 'Plan';

    const cleaned = normalized
        .replace(/^#+\s*/, '')
        .replace(/^[-*+]\s+/, '')
        .replace(/^\d+\.\s+/, '');

    const sentenceMatch = cleaned.match(/(.+?[.!?])(?:\s|$)/);
    const firstSentence = sentenceMatch?.[1] || cleaned;
    const compact = firstSentence.replace(/\s+/g, ' ').trim();
    return compact.length > 160 ? compact.slice(0, 160).trim() : compact || 'Plan';
};
