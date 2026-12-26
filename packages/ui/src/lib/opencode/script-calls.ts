import { z } from 'zod';
import type { JsonValue, Metadata } from './model';
import { openChamberCallSummary } from './tools';
import { optionalText } from './toolInputSchemas';
import { isRecord } from '@/lib/utils';

export function record(value: JsonValue | undefined): Metadata | undefined {
    return isRecord(value) && !Array.isArray(value) ? value : undefined;
}
const report = z.object({ schemaVersion: z.literal(1), action: z.string(), ok: z.boolean() });
const dispatch = z.object({ sessionId: optionalText, prompt: z.string().optional().catch(undefined) });
export type ScriptCall = {
    index: number;
    tool: string;
    input: Metadata;
    metadata?: Metadata;
    status?: string;
    outcome?: boolean;
};

export function scriptCalls(metadata: Metadata | undefined): ScriptCall[] {
    if (!Array.isArray(metadata?.toolCalls)) return [];
    const result: ScriptCall[] = [];
    for (const [index, value] of metadata.toolCalls.entries()) {
        const row = record(value);
        const tool = optionalText.parse(row?.tool);
        if (!row || !tool) continue;
        const call: ScriptCall = {
            index, tool, status: optionalText.parse(row.status),
            input: record(row.input) ?? {}, metadata: record(row.metadata),
        };
        if (call.metadata?.openchamber) {
            const own = report.safeParse(call.metadata.openchamber);
            if (own.success && own.data.action === openChamberCallSummary(tool, call.input)?.action) call.outcome = own.data.ok;
        }
        result.push(call);
    }
    return result;
}

export function dispatchInput(call: ScriptCall) {
    const { action, parameters } = call.input;
    if (action !== 'session.send' && action !== 'session.create' && action !== 'session.fork') return;
    if (!openChamberCallSummary(call.tool, call.input)) return;
    const args = dispatch.safeParse(parameters ?? call.input);
    if (args.success) return { id: args.data.sessionId, prompt: args.data.prompt, action };
}
