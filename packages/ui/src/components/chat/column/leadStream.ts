import type { Part } from '@/lib/opencode/model';
import { renderedPage } from '@/lib/opencode/tools';
import { scriptCards } from '@/lib/opencode/script-cards';
import { mayHaveReplyBlock } from '@/lib/leadConversation';
import { isPartAppend } from '@/sync/part-appends';

const page = (part: Part) => part.type === 'tool' && part.state.status !== 'pending'
    && (renderedPage(part.tool, part.state) !== null || scriptCards(part).some((card) => card.tool === 'openchamber_render'));
const closingLine = /^ {0,3}(?:`{3,}|~{3,})[ \t]*$/;

function changedBlock(before: Part, after: Part) {
    if (before.type !== 'text' || after.type !== 'text' || !isPartAppend(before, after)
        || after.text.length < before.text.length) return mayHaveReplyBlock(before) || mayHaveReplyBlock(after);
    const start = before.text.length;
    if (after.text.length === start) return false;
    if (after.text.includes('</openui-lang>', Math.max(0, start - 13))) return true;
    const added = after.text.slice(start);
    if (/[`~]/.test(added) && /(?:`{3,}|~{3,})[ \t]*(?:\r?\n|$)/.test(after.text.slice(Math.max(0, start - 2)))) return true;
    if (/^[ \t]*(?:\r?\n|$)/.test(added)) return false;
    let end = start;
    while (end && (before.text[end - 1] === ' ' || before.text[end - 1] === '\t')) end--;
    if (before.text[end - 1] !== '`' && before.text[end - 1] !== '~') return false;
    return closingLine.test(before.text.slice(before.text.lastIndexOf('\n') + 1));
}

export function compareLeadStream(id: string, background: boolean) {
    return (_shown: Record<string, Part[]>, next: Record<string, Part[]>, lastRead: Record<string, Part[]>) => {
        const before = lastRead[id];
        const after = next[id];
        if (!background && isPartAppend(before, after)) return true;
        for (let i = 0; i < Math.max(before.length, after.length); i++) {
            const left = before[i];
            const right = after[i];
            if (left === right) continue;
            if ((left && page(left)) || (right && page(right))) return false;
            if (!background) continue;
            if (!left || !right) {
                if (mayHaveReplyBlock(left ?? right)) return false;
            } else if (changedBlock(left, right)) return false;
        }
        return true;
    };
}
