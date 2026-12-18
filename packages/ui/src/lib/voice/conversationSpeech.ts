import type { LatestReplyRecord } from '@/lib/messages/latestReply';
import type { Part } from '@/lib/opencode/model';
import { renderedPage } from '@/lib/opencode/tools';
import { scriptCards } from '@/lib/opencode/script-cards';
import { isLeadProjection, type leadPublications } from '@/lib/leadConversation';

export type VoicePublications = ReturnType<typeof leadPublications>;

export interface SpokenUpdate {
    message: string;
    key: string;
    text: string;
    program?: string;
    final?: boolean;
    skipQuestions?: boolean;
    sources?: Array<{ id: string; text: string }>;
}

export function visibleSpeech(history: LatestReplyRecord[]) {
    const visible = new Map(history.map(record => [record.info.id, record.parts]));
    return (item: SpokenUpdate) => {
        if (item.key.startsWith('lead:')) return true;
        const parts = visible.get(item.message);
        if (!parts) return false;
        return !item.sources || item.sources.every(source =>
            parts.some(part => part.type === 'text' && part.id === source.id && part.text === source.text));
    };
}

export async function spokenText(item: SpokenUpdate) {
    if (item.program) {
        const { spokenQuestions } = await import('@/components/chat/uiBlocks/catalog');
        return spokenQuestions(item.program) || item.text;
    }
    if (!/```|~~~|openui-lang|root\s*=\s*Stack\s*\(|^ {4}\S/m.test(item.text)) return item.text;
    const { fromMarkdown } = await import('mdast-util-from-markdown');
    const { fenceReplyUiBlocks, replyUiBlockProgram } = await import('@/components/chat/uiBlocks/taggedBlocks');
    const markdown = fenceReplyUiBlocks(item.text);
    const lines: string[] = [];
    for (const node of fromMarkdown(markdown).children) {
        if (node.type !== 'code') {
            if (node.position) lines.push(markdown.slice(node.position.start.offset, node.position.end.offset));
        } else if (node.lang === 'openui-lang' && !item.skipQuestions) {
            const { spokenQuestions } = await import('@/components/chat/uiBlocks/catalog');
            lines.push(spokenQuestions(replyUiBlockProgram(node.value, node.meta)));
        }
    }
    return lines.filter(Boolean).join('\n');
}

export class ConversationSpeech {
    private tail?: string;
    private chat?: boolean;
    private published: VoicePublications;
    private readonly consumed = new Set<string>();

    private mark(key: string) {
        this.consumed.add(key);
        if (this.consumed.size > 512) this.consumed.delete(this.consumed.values().next().value!);
    }

    observe(history: LatestReplyRecord[], chat: boolean, prompt?: string, published?: VoicePublications) {
        const changed = this.chat !== undefined && this.chat !== chat;
        let start = history.length;
        if (this.chat !== undefined && !changed) {
            while (start > 0 && history[start - 1].info.id !== this.tail) start--;
            if (start > 0) start--;
            else if (this.tail) start = history.length;
        }
        if (!changed && prompt && start === history.length) {
            const index = history.findIndex(record => record.info.id === prompt);
            if (index >= 0) start = index + 1;
        }
        const updates: SpokenUpdate[] = [];
        const previous = this.published;
        this.published = published;
        if (chat && this.chat && published && published !== previous) {
            const added = new Set(Object.keys(published).filter(id => published[id] === true && previous?.[id] !== true));
            if (added.size) {
                for (const record of history) {
                    if (added.has(record.info.id) && isLeadProjection(record.info)) {
                        updates.push(...this.collect(record, record.parts, true));
                    }
                }
            }
        }
        this.chat = chat;
        this.tail = history.at(-1)?.info.id;
        if (start === history.length && history.length) {
            const last = history[history.length - 1];
            this.collect(last, last.parts, false);
        }
        for (let i = start; i < history.length; i++) {
            const record = history[i];
            updates.push(...this.collect(record, record.parts, true));
        }
        return { changed, updates };
    }

    stream(record: LatestReplyRecord, parts: Part[]) {
        return this.tail === record.info.id ? this.collect(record, parts, true) : [];
    }

    private collect({ info }: LatestReplyRecord, parts: Part[], emit: boolean): SpokenUpdate[] {
        if (info.role !== 'assistant' || info.error || info.closedLocally || info.finish === 'error') return [];
        const finished = Boolean(info.time.completed) && (info.finish === 'stop' || info.finish === 'tool-calls');
        const cardOnly = isLeadProjection(info) && this.published?.[info.id] !== true;
        const sources: Array<{ id: string; text: string }> = [];
        const questions: SpokenUpdate[] = [];
        let last = '';
        for (const part of parts) {
            if (part.type === 'tool') {
                for (const card of part.tool === 'execute' ? scriptCards(part) : [part]) {
                    const key = `page:${card.callID}`;
                    if (this.consumed.has(key)) continue;
                    const page = renderedPage(card.tool, card.state);
                    if (!page || (page.ask.kind !== 'waiting' && page.ask.kind !== 'later')) continue;
                    this.mark(key);
                    questions.push({ message: info.id, key, text: page.title, program: page.ui });
                }
            }
            if (part.type !== 'text' || (!finished && part.time?.end === undefined)) continue;
            const partKey = cardOnly ? `card:${part.id}` : part.id;
            if (!part.text.trim() || this.consumed.has(partKey)) continue;
            this.mark(partKey);
            sources.push({ id: part.id, text: part.text });
            last = partKey;
        }
        if (!emit) return [];
        const final = finished && info.finish === 'stop' && !cardOnly;
        if (sources.length) questions.unshift({
            message: info.id, key: final ? info.id : last, text: sources.map(source => source.text).join('\n\n'), final, sources,
            skipQuestions: !cardOnly && sources.some(source => this.consumed.has(`card:${source.id}`)),
        });
        return questions;
    }
}
