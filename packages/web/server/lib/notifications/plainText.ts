export const PLAIN_TEXT_SOURCE_CHARS = 4000;

const LINE_BREAK = /\r\n?/g;
const CONTAINER_MARKER = /^[ \t]*(?:>[ \t]?|(?:[*+-]|\d{1,9}[.)])(?:[ \t]+|$))/;
const FENCE_OPEN = /^[ \t]*(`{3,}(?!`)[^`]*|~{3,}(?!~).*)$/;
const FENCE_CLOSE = /^[ \t]*(?:>[ \t]?)*[ \t]*(`{3,}|~{3,})[ \t]*$/;
const QUOTE_PREFIX = /^[ \t]*(?:>[ \t]?)+/;
const INLINE_CODE_RUN = /`+/g;
const HTML_COMMENT = /<!--[\s\S]*?-->/g;
const LINK_OR_IMAGE = /!?\[([^\]]*)\]\([^)]*\)/g;
const BLOCK_MARKERS = [
    /^ {0,3}(?:>\s?)+/gm,
    /^ {0,3}#{1,6}\s+/gm,
    /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm,
    /^ {0,3}[*+-][ \t]+/gm,
];
const BLOCK_MARKER_PASSES = 3;
const LIST_ITEM = /^[ \t]*(?:[*+-]|\d{1,9}[.)])[ \t]+/;
const NESTED_BULLET = /^(?: {4,}| {0,3}\t)[ \t]*[*+-][ \t]+/;
const EMPHASIS_RUN = /\*+|_+/g;
const WHITESPACE = /\s/u;
const PUNCTUATION = /[\p{P}\p{S}]/u;

const plainTextSentinel = (text: string): string => {
    let sentinel = '';
    for (let candidate = 0xe000; candidate <= 0xf8ff && text.includes(sentinel); candidate += 1) {
        sentinel = String.fromCharCode(candidate);
    }
    return sentinel;
};

const protectInlineCode = (text: string, protect: (code: string) => string): string => {
    const runs = Array.from(text.matchAll(INLINE_CODE_RUN), (match) => ({ start: match.index, length: match[0].length }));
    if (runs.length < 2) {
        return text;
    }

    const nextOfLength: number[] = runs.map(() => -1);
    const lastOfLength = new Map<number, number>();
    for (let index = runs.length - 1; index >= 0; index -= 1) {
        const run = runs[index];
        if (!run) {
            continue;
        }
        const next = lastOfLength.get(run.length);
        if (next !== undefined) {
            nextOfLength[index] = next;
        }
        lastOfLength.set(run.length, index);
    }

    let output = '';
    let cursor = 0;
    for (let index = 0; index < runs.length - 1; index += 1) {
        const open = runs[index];
        if (!open || open.start < cursor) {
            continue;
        }
        const close = nextOfLength[index] ?? -1;
        const closeRun = runs[close];
        if (!closeRun) {
            continue;
        }
        output += text.slice(cursor, open.start) + protect(text.slice(open.start + open.length, closeRun.start));
        cursor = closeRun.start + open.length;
        index = close;
    }
    return output + text.slice(cursor);
};

const splitContainer = (line: string) => {
    let prefix = '';
    let rest = line;
    for (let match = CONTAINER_MARKER.exec(rest); match && match[0]; match = CONTAINER_MARKER.exec(rest)) {
        prefix += match[0];
        rest = rest.slice(match[0].length);
    }
    return { prefix, rest };
};

const protectFences = (text: string, protect: (code: string) => string): string => {
    const output: string[] = [];
    let fence: { run: string; quoted: boolean; body: string[] } | null = null;
    for (const line of text.split('\n')) {
        if (fence) {
            const close = FENCE_CLOSE.exec(line)?.[1];
            if (close && close.charAt(0) === fence.run.charAt(0) && close.length >= fence.run.length) {
                output[output.length - 1] += protect(fence.body.join('\n').trim());
                fence = null;
            } else {
                fence.body.push(fence.quoted ? line.replace(QUOTE_PREFIX, '') : line);
            }
            continue;
        }
        const { prefix, rest } = splitContainer(line);
        const open = FENCE_OPEN.exec(rest)?.[1];
        if (!open) {
            output.push(line);
            continue;
        }
        output.push(prefix);
        fence = { run: /^(`+|~+)/.exec(open)?.[1] ?? open, quoted: prefix.includes('>'), body: [] };
    }
    if (fence) {
        output[output.length - 1] += protect(fence.body.join('\n').trim());
    }
    return output.join('\n');
};

const isWhitespace = (char: string): boolean => char === '' || WHITESPACE.test(char);
const isPunctuation = (char: string): boolean => PUNCTUATION.test(char);

type EmphasisRun = { start: number; end: number; char: string; length: number; left: number; canOpen: boolean; canClose: boolean };

const readEmphasisRun = (text: string, start: number, run: string): EmphasisRun => {
    const end = start + run.length;
    const before = text.charAt(start - 1);
    const after = text.charAt(end);
    const leftFlanking = !isWhitespace(after) && (!isPunctuation(after) || isWhitespace(before) || isPunctuation(before));
    const rightFlanking = !isWhitespace(before) && (!isPunctuation(before) || isWhitespace(after) || isPunctuation(after));
    const char = run.charAt(0);
    return {
        start,
        end,
        char,
        length: run.length,
        left: run.length,
        canOpen: char === '*' ? leftFlanking : leftFlanking && (!rightFlanking || isPunctuation(before)),
        canClose: char === '*' ? rightFlanking : rightFlanking && (!leftFlanking || isPunctuation(after)),
    };
};

const canPair = (open: EmphasisRun, close: EmphasisRun): boolean =>
    open.char === close.char
    && (!(open.canClose || close.canOpen) || (open.length + close.length) % 3 !== 0 || (open.length % 3 === 0 && close.length % 3 === 0));

const unwrapEmphasis = (text: string): string => {
    const runs = Array.from(text.matchAll(EMPHASIS_RUN), (match) => readEmphasisRun(text, match.index, match[0]));
    const openers: EmphasisRun[] = [];
    const bottoms = new Map<string, number>();
    const truncate = (length: number) => {
        openers.length = length;
        for (const [kind, bottom] of bottoms) {
            if (bottom > length) bottoms.set(kind, length);
        }
    };
    let changed = false;
    for (const run of runs) {
        const kind = `${run.char}${run.length % 3}${run.canOpen ? 1 : 0}`;
        while (run.canClose && run.left > 0) {
            let index = openers.length - 1;
            const bottom = bottoms.get(kind) ?? 0;
            let open: EmphasisRun | undefined;
            for (; index >= bottom; index -= 1) {
                const candidate = openers[index];
                if (candidate && canPair(candidate, run)) {
                    open = candidate;
                    break;
                }
            }
            if (!open) {
                bottoms.set(kind, openers.length);
                break;
            }
            const used = open.left >= 2 && run.left >= 2 ? 2 : 1;
            open.left -= used;
            run.left -= used;
            changed = true;
            truncate(open.left > 0 ? index + 1 : index);
        }
        if (run.canOpen && run.left > 0) {
            openers.push(run);
        }
    }

    if (!changed) {
        return text;
    }
    let output = '';
    let cursor = 0;
    for (const run of runs) {
        output += text.slice(cursor, run.start) + run.char.repeat(run.left);
        cursor = run.end;
    }
    return output + text.slice(cursor);
};

const unwrapNestedBullets = (text: string): string => {
    let inList = false;
    return text.split('\n').map((line) => {
        if (!line.trim()) {
            return line;
        }
        if (inList && NESTED_BULLET.test(line)) {
            return line.replace(NESTED_BULLET, '');
        }
        inList = LIST_ITEM.test(line) || (inList && /^[ \t]/.test(line));
        return line;
    }).join('\n');
};

const restorePlaceholders = (text: string, sentinel: string, codeBlocks: string[]): string => {
    let restored = text;
    for (let pass = 0; pass <= codeBlocks.length; pass += 1) {
        if (!restored.includes(sentinel)) {
            break;
        }
        restored = restored
            .split(sentinel)
            .map((part, index) => (index % 2 === 1 ? codeBlocks[Number(part)] ?? '' : part))
            .join('');
    }
    return restored;
};

export const markdownToPlainText = (text: string, options: { fences?: 'keep' | 'drop' } = {}): string => {
    let source = text.replace(LINE_BREAK, '\n');
    if (options.fences === 'drop') {
        source = protectFences(source, () => '').slice(0, PLAIN_TEXT_SOURCE_CHARS);
    }
    const sentinel = plainTextSentinel(source);
    const codeBlocks: string[] = [];
    const protect = (block: string) => `${sentinel}${codeBlocks.push(block) - 1}${sentinel}`;

    const prose = protectInlineCode(protectFences(source, protect), protect)
        .replace(HTML_COMMENT, '')
        .replace(LINK_OR_IMAGE, '$1');

    let blocks = unwrapNestedBullets(prose);
    for (let pass = 0; pass < BLOCK_MARKER_PASSES; pass += 1) {
        const next = BLOCK_MARKERS.reduce((value, marker) => value.replace(marker, ''), blocks);
        if (next === blocks) {
            break;
        }
        blocks = next;
    }

    return restorePlaceholders(unwrapEmphasis(blocks), sentinel, codeBlocks)
        .replace(/\s+/g, ' ')
        .trim();
};
