import type { Message, ToolInput, ToolPart as ToolPartType } from '@/lib/opencode/model';
import type { SubagentRun } from '@/lib/opencode/subagent-run';
import { OPENCODE_TOOLS } from '@/lib/opencode/tools';
import { getLastOutputLine } from './parts/toolOutput';

type ShellRow = { part: ToolPartType; failureReason?: string };

export const toShellRow = (message: Extract<Message, { role: 'shell' }>): ShellRow => {
    const input = { command: message.command };
    const start = message.time.created;
    const end = message.time.completed ?? start;
    const output = message.output?.output ?? '';
    const failed = message.status === 'killed'
        || message.status === 'timeout'
        || message.signal !== undefined
        || (message.exit !== undefined && message.exit !== 0);
    const base = {
        id: `${message.id}:shell`,
        sessionID: message.sessionID,
        messageID: message.id,
        type: 'tool' as const,
        callID: message.shellID,
        tool: OPENCODE_TOOLS.shell,
    };
    if (message.status === 'running') {
        return { part: { ...base, state: { status: 'running', input, metadata: { output }, time: { start } } } };
    }
    if (failed) {
        const detail = message.signal ?? message.exit;
        const reason = detail !== undefined ? `${message.status} (${detail})` : message.status;
        const lastLineIsReason = message.status === 'exited'
            && message.signal === undefined
            && message.output?.truncated !== true;
        return {
            part: { ...base, state: { status: 'error', input, error: reason, output, time: { start, end } } },
            failureReason: (lastLineIsReason ? getLastOutputLine(output) : undefined) ?? reason,
        };
    }
    return { part: { ...base, state: { status: 'completed', input, output, time: { start, end } } } };
};

type SyntheticMessage = Extract<Message, { role: 'synthetic' }>;

export const toSubagentToolPart = (message: SyntheticMessage, run: SubagentRun, startedAt: number): ToolPartType => {
    const input: ToolInput = run.agent
        ? { agent: run.agent, description: run.description ?? '' }
        : { description: run.description ?? '' };
    const metadata = { sessionID: run.childSessionID };
    const end = message.time.created;
    const base = {
        id: `${message.id}:subagent`,
        sessionID: message.sessionID,
        messageID: message.id,
        type: 'tool' as const,
        callID: run.childSessionID,
        tool: OPENCODE_TOOLS.subagent,
    };
    switch (run.state) {
        case 'running':
            return { ...base, state: { status: 'running', input, metadata, time: { start: startedAt } } };
        case 'completed':
            return { ...base, state: { status: 'completed', input, metadata, output: run.output, time: { start: startedAt, end } } };
        case 'error':
        case 'cancelled':
            return { ...base, state: { status: 'error', input, metadata, error: run.output, time: { start: startedAt, end } } };
    }
};
