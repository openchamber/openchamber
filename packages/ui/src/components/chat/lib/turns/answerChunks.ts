import type { TextPart } from '@/lib/opencode/model';
import { parseMarkdownBlocksWithMath } from '../../markdown/mathBlocks';

const ANSWER_CHUNK_MIN_LENGTH = 3000;

const ANSWER_CHUNK_TARGET_LENGTH = 2000;

const DOCUMENT_WIDE_DEFINITION = /^ {0,3}\[[^\]\n]+\]:/m;

const startsWithParagraphOrHeading = (block: string): boolean => (
    /^ {0,3}(#{1,6} |[\p{L}\p{N}*_`"'([!])/u.test(block)
    && !/^ {0,3}(\d+[.)] |[-*+] |```|~~~|\|)/.test(block)
);

const NO_CUTS: readonly number[] = [];

const cutLongAnswer = (text: string): readonly number[] => {
    if (DOCUMENT_WIDE_DEFINITION.test(text)) return NO_CUTS;
    const cuts: number[] = [];
    let offset = 0;
    let chunkStart = 0;
    for (const block of parseMarkdownBlocksWithMath(text)) {
        if (offset - chunkStart >= ANSWER_CHUNK_TARGET_LENGTH
            && text.length - offset >= ANSWER_CHUNK_TARGET_LENGTH / 2
            && startsWithParagraphOrHeading(block)) {
            cuts.push(offset);
            chunkStart = offset;
        }
        offset += block.length;
    }
    return offset === text.length && cuts.length > 0 ? cuts : NO_CUTS;
};

const cutsByPart = new WeakMap<TextPart, { text: string; cuts: readonly number[] }>();

export const answerChunkCuts = (part: TextPart): readonly number[] => {
    const { text } = part;
    if (text.length < ANSWER_CHUNK_MIN_LENGTH) return NO_CUTS;
    const cached = cutsByPart.get(part);
    if (cached?.text === text) return cached.cuts;
    const cuts = cutLongAnswer(text);
    cutsByPart.set(part, { text, cuts });
    return cuts;
};
