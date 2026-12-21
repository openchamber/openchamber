import { proseTextDirection } from '@/lib/i18n/textDirection';
import type { InlineTextNode } from './attachmentCitationChips';

export function withLineDirectionMarks(nodes: readonly InlineTextNode[], keyPrefix: string): InlineTextNode[] {
    return markPlainTextLineDirections(nodes, isValidElement, (dir, line) => (
        <span key={`${keyPrefix}-${line}`} data-oc-line-dir={dir} aria-hidden="true" />
    ));
}

export function markPlainTextLineDirections<T>(
    nodes: readonly (string | T)[],
    isChip: (node: string | T) => node is T,
    markDirection: (dir: 'ltr' | 'rtl', line: number) => T,
): (string | T)[] {
    const lines = [''];
    for (const node of nodes) {
        if (isChip(node)) continue;
        const [first, ...rest] = node.split('\n');
        lines[lines.length - 1] += first;
        lines.push(...rest);
    }
    const directions = lines.map(proseTextDirection);
    const mark = (line: number): T[] => {
        const dir = directions[line];
        return dir ? [markDirection(dir, line)] : [];
    };

    const marked: (string | T)[] = mark(0);
    let line = 0;
    for (const node of nodes) {
        if (isChip(node)) {
            marked.push(node);
            continue;
        }
        node.split('\n').forEach((segment, index) => {
            if (index > 0) {
                line += 1;
                marked.push('\n', ...mark(line));
            }
            if (segment) marked.push(segment);
        });
    }
    return marked;
}
import { isValidElement } from 'react';
