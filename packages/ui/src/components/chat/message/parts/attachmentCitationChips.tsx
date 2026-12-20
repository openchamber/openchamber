import React from 'react';

import { FileTypeIcon } from '@/components/icons/FileTypeIcon';
import { CHIP_TRAILING_PUNCTUATION, INLINE_REFERENCE_CHIP_CLASS, INTERACTIVE_REFERENCE_CHIP_CLASS, REFERENCE_CHIP_LABEL_CLASS } from '@/lib/messages/inlineMessageLinks';
import { findAttachmentCitationRanges } from '../../attachmentCitations';

export type InlineTextNode = string | React.ReactElement;

const INLINE_BUTTON_STYLE = { minHeight: 0, minWidth: 0 };

// oxlint-disable-next-line react/only-export-components -- private chip drawn by the exported text splitter
const AttachmentCitationChip: React.FC<{ filename: string; openable: boolean }> = ({ filename, openable }) => {
    const content = (
        <>
            <FileTypeIcon filePath={filename} className="h-[1.1em] w-[1.1em] shrink-0" />
            <span className={REFERENCE_CHIP_LABEL_CLASS}>{filename}</span>
        </>
    );
    if (!openable) {
        return <span className={INLINE_REFERENCE_CHIP_CLASS} title={filename}>{content}</span>;
    }
    return (
        <button
            type="button"
            className={INTERACTIVE_REFERENCE_CHIP_CLASS}
            style={INLINE_BUTTON_STYLE}
            data-attachment-open={filename}
            title={filename}
        >
            {content}
        </button>
    );
};

export function withAttachmentChips(
    text: string,
    filenames: readonly string[],
    keyPrefix: string,
    isOpenable?: (filename: string) => boolean,
): InlineTextNode[] {
    if (filenames.length === 0) return [text];
    const ranges = findAttachmentCitationRanges(text, [...filenames]);
    if (ranges.length === 0) return [text];
    const nodes: InlineTextNode[] = [];
    let cursor = 0;
    for (const range of ranges) {
        if (range.start > cursor) nodes.push(text.slice(cursor, range.start));
        const filename = text.slice(range.start + 1, range.end - 1).trim();
        nodes.push(
            <AttachmentCitationChip
                key={`${keyPrefix}-${range.start}`}
                filename={filename}
                openable={isOpenable?.(filename) ?? false}
            />,
        );
        cursor = range.end;
    }
    if (cursor < text.length) nodes.push(text.slice(cursor));
    return nodes;
}

export function glueChipPunctuation(nodes: readonly InlineTextNode[], keyPrefix: string): InlineTextNode[] {
    return joinChipPunctuation(nodes, React.isValidElement, (node, trailing, index) => (
        <span key={`${keyPrefix}-${index}`} className="whitespace-nowrap">{node}{trailing}</span>
    ));
}

export function joinChipPunctuation<T>(
    nodes: readonly (string | T)[],
    isChip: (node: string | T) => node is T,
    wrap: (node: T, trailing: string, index: number) => T,
): (string | T)[] {
    const glued: (string | T)[] = [];
    for (let index = 0; index < nodes.length; index++) {
        const node = nodes[index];
        const next = nodes[index + 1];
        if (!isChip(node) || next === undefined || isChip(next)) {
            glued.push(node);
            continue;
        }
        const trailing = CHIP_TRAILING_PUNCTUATION.exec(next)?.[0];
        if (!trailing) {
            glued.push(node);
            continue;
        }
        glued.push(wrap(node, trailing, index));
        if (next.length > trailing.length) glued.push(next.slice(trailing.length));
        index++;
    }
    return glued;
}
