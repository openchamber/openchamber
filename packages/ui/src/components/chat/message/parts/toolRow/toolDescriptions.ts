import { getToolMetadata } from '@/lib/toolHelpers';
import type { Agent, ToolInput, ToolPart as ToolPartType, ToolState as ToolStateUnion } from '@/lib/opencode/model';
import { useI18n } from '@/lib/i18n';
import { agentLabelById } from '@/lib/agentLabel';
import { isShellTool, isSubagentTool, isTodoWriteTool, isOpenChamberTool, normalizeToolName, opencodeNamespaceTool, openChamberCallSummary, subagentAgent, subagentDescription, toolDescription, type ToolDescription } from '@/lib/opencode/tools';
import { CANCEL_TOOL, cancelToolIds } from '@/lib/opencode/cancelTool';
import { toolContentShellEnvelope } from '@/lib/opencode/toolContentShells';
import { opencodeCallSucceeded, opencodeToolVerb } from '../opencodeToolResult';
import { openChamberVerbKey, parseOpenChamberEnvelope, secretRowView } from '../openChamberToolEnvelope';
import type { ToolStateWithMetadata } from './types';
import { getRelativePath } from './toolPaths';
import { formatShellCommandPreview } from './shellCommandPreview';

export const getToolDescriptionPath = (part: ToolPartType, state: ToolStateUnion, currentDirectory: string): string | null => {
    const stateWithData = state as ToolStateWithMetadata;
    const described = toolDescription(part.tool, stateWithData.input, stateWithData.metadata);
    if (described?.kind !== 'path') {
        return null;
    }
    return getRelativePath(described.value, currentDirectory);
};

type DescriptionTranslate = ReturnType<typeof useI18n>['t'];

export const toolStatusDetail = (part: ToolPartType, t: DescriptionTranslate, failure?: string) => {
    const code = part.native && isShellTool(part.tool) && (part.state.status === 'completed' || part.state.status === 'error')
        ? part.native.exit : undefined;
    return failure || (code ? t('markdownRenderer.code.run.failed', { code }) : undefined);
};

const describeTool = (described: ToolDescription | null, currentDirectory: string, t: DescriptionTranslate, namespace?: string): string => {
    if (!described) return '';
    switch (described.kind) {
        case 'path':
            return getRelativePath(described.value, currentDirectory);
        case 'text':
            return described.value;
        case 'questions':
            return t('chat.toolPart.questionsAsked', { count: described.count });
        case 'files':
            return t('chat.toolPart.filesCount', { count: described.count });
        case 'tools': {
            const counts = new Map<string, number>();
            const add = (label: string, count: number) => counts.set(label, (counts.get(label) ?? 0) + count);
            for (const { name, count, completed, actions } of described.calls) {
                const opencode = opencodeToolVerb(name);
                if (opencode) add(completed ? t(opencode.key) : opencode.tool, count);
                else if (isOpenChamberTool(name) && namespace && actions.length > 0) actions.forEach(({ action, count: times }) => add(action, times));
                else if (isOpenChamberTool(name)) add(getToolMetadata(name).displayName, count);
                else add(namespace && name.toLowerCase().startsWith(`${namespace}.`) ? name.slice(namespace.length + 1) : name, count);
            }
            const named = [...counts]
                .map(([name, count]) => (count > 1 ? `${name} \u00d7${count}` : name))
                .join(', ');
            return described.overflow > 0
                ? `${named}, ${t('chat.toolPart.moreToolCalls', { count: described.overflow })}`
                : named;
        }
    }
};

export const toolDisplayName = (toolName: string, t: DescriptionTranslate): string => (
    isTodoWriteTool(toolName) ? t('chat.workStatus.section.tasks') : getToolMetadata(toolName).displayName
);

export const toolRowName = (toolName: string, t: DescriptionTranslate): string => (
    toolDisplayName(opencodeNamespaceTool(toolName) ? toolName : normalizeToolName(toolName) || toolName, t)
);

export const getToolDescription = (part: ToolPartType, state: ToolStateUnion, currentDirectory: string, t: DescriptionTranslate, agents: readonly Pick<Agent, 'name' | 'displayName' | 'native'>[], namespace?: string): string => {
    const stateWithData = state as ToolStateWithMetadata;
    if (isShellTool(part.tool)) {
        const command = stateWithData.input?.command;
        if (typeof command === 'string' && command.trim().length > 0) {
            const workdir = typeof stateWithData.input?.workdir === 'string' ? stateWithData.input.workdir : undefined;
            return formatShellCommandPreview(command, currentDirectory, workdir);
        }
    }
    if (isSubagentTool(part.tool) && !subagentDescription(stateWithData.input)) {
        const agent = subagentAgent(stateWithData.input);
        return agent ? agentLabelById(agents, agent, t) : '';
    }
    if (normalizeToolName(part.tool) === CANCEL_TOOL) {
        return cancelToolIds(stateWithData.input).join(', ');
    }
    return describeTool(toolDescription(part.tool, stateWithData.input, stateWithData.metadata), currentDirectory, t, namespace);
};

export const describeOpenChamberRow = (
    part: ToolPartType,
    input: ToolInput | undefined,
    output: string | undefined,
    translate: ReturnType<typeof useI18n>['t'],
): string | null => {
    if (part.state.status !== 'completed') return null;
    const summary = openChamberCallSummary(part.tool, input);
    const envelope = parseOpenChamberEnvelope(output) ?? toolContentShellEnvelope(part);
    const run = secretRowView(envelope);
    if (summary && run) {
        const verb = translate(run.key, run.code === undefined ? undefined : { code: String(run.code) });
        if (run.notSaved) return `${verb} · ${translate('chat.toolPart.openchamber.secretRun.notSaved', { names: run.notSaved.join(', ') })}`;
        return summary.detail ? `${verb} · ${summary.detail.slice(0, 120)}` : verb;
    }
    const key = openChamberVerbKey(envelope, input);
    if (!summary || !key || envelope?.ok !== true) return null;
    const verb = translate(key);
    return summary.detail ? `${verb} \u00b7 ${summary.detail.slice(0, 120)}` : verb;
};

export const describeOpencodeRow = (
    part: ToolPartType,
    detail: string,
    translate: ReturnType<typeof useI18n>['t'],
): string | null => {
    const verb = opencodeToolVerb(part.tool);
    if (!verb) return null;
    const action = opencodeCallSucceeded(part) ? translate(verb.key) : verb.tool;
    return detail ? `${action} \u00b7 ${detail.slice(0, 120)}` : action;
};
