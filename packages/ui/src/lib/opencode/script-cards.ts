import type { JsonValue, Metadata, ToolPart, ToolState } from './model';
import { isRecord } from '@/lib/utils';
import { optionalText } from './toolInputSchemas';
import { isShownInPlace } from './tools';

const object = (value: JsonValue | undefined): Metadata | undefined =>
    isRecord(value) && !Array.isArray(value) ? value : undefined;

export function scriptCards(part: ToolPart): ToolPart[] {
    const parent = part.state;
    if (part.tool !== 'execute' || parent.status === 'pending') return [];
    const calls = parent.metadata?.toolCalls;
    if (!Array.isArray(calls)) return [];
    const cards: ToolPart[] = [];
    for (const item of calls) {
        const row = object(item);
        const metadata = object(row?.metadata);
        const callID = optionalText.parse(metadata?.openchamberCallID);
        if (!row || !metadata || !callID) continue;
        const tool = row.tool;
        if (tool !== 'openchamber_render' && tool !== 'openchamber_secret'
            && tool !== 'openchamber_image' && tool !== 'openchamber_workflow') continue;
        const input = object(row.input) ?? {};
        const { start } = parent.time;
        const time = { start, end: parent.status === 'running' ? start : parent.time.end };
        let state: ToolState;
        if (row.status === 'completed') {
            const result = object(metadata.openchamber);
            const output = result && (result.images || result.runId)
                ? JSON.stringify({ ok: result.ok, action: result.action, data: result }) : '';
            state = { status: 'completed', input, metadata, time, output };
        } else if (row.status === 'running' && parent.status === 'running') {
            state = { status: 'running', input, metadata, time: { start } };
        } else {
            state = { status: 'error', input, metadata, time, error: '' };
        }
        if (isShownInPlace(tool, state)) cards.push({
            ...part, id: `${part.id}:${callID}`, callID, tool, state,
        });
    }
    return cards;
}

export function replacesScriptRow(part: ToolPart, cards: ToolPart[]) {
    return cards.length === 1 && part.state.status !== 'pending' && part.state.status !== 'error'
        && part.state.metadata?.error !== true && Array.isArray(part.state.metadata?.toolCalls)
        && part.state.metadata.toolCalls.length === 1;
}
