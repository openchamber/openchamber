import type { useI18n } from '@/lib/i18n';
import type { Agent, ToolPart } from '@/lib/opencode/model';
import { isExecuteTool, isOpenChamberTool, openChamberCallSummary } from '@/lib/opencode/tools';
import { dispatchInput, scriptCalls, type ScriptCall } from '@/lib/opencode/script-calls';
import { optionalText } from '@/lib/opencode/toolInputSchemas';
import { toolContentShellEnvelope } from '@/lib/opencode/toolContentShells';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { openChamberVerbKey, parseOpenChamberEnvelope } from '../openChamberToolEnvelope';
import { opencodeToolVerb } from '../opencodeToolResult';
import { getToolDescription, toolDisplayName } from './toolDescriptions';

type Translate = ReturnType<typeof useI18n>['t'];
type AgentCatalog = readonly Pick<Agent, 'name' | 'displayName' | 'native'>[];

export function callFailed(call: ScriptCall) {
    return call.status === 'error' || call.outcome === false;
}

export function callLabel(call: ScriptCall, part: ToolPart, directory: string, t: Translate, agents: AgentCatalog) {
    const { tool, input, metadata } = call;
    const info = openChamberCallSummary(tool, input);
    const verb = opencodeToolVerb(tool);
    const sent = dispatchInput(call);
    const target = sent?.action === 'session.send' && sent.id
        ? useGlobalSessionsStore.getState().entityById.get(sent.id)?.title ?? sent.id : undefined;
    const action = info?.action;
    const key = action && call.outcome === true && call.status === 'completed' ? openChamberVerbKey({ action }, input) : undefined;
    const state = { ...part.state, input, metadata };
    const detail = target ?? (info && sent ? undefined : info?.detail)
        ?? (!info && !isExecuteTool(tool) ? getToolDescription({ ...part, tool, state }, state, directory, t, agents) : '');
    const operation = key ? t(key) : verb ? (call.status === 'completed' ? t(verb.key) : verb.tool) : action;
    const fallback = input.query ?? input.url ?? input.pattern ?? input.label ?? input.name;
    const value = detail || optionalText.parse(fallback)?.slice(0, 140);
    return { title: toolDisplayName(tool, t), detail: [operation, value].filter(Boolean).join(' · ') };
}

export function scriptPresentation(part: ToolPart, directory: string, t: Translate, agents: AgentCatalog) {
    if (!isExecuteTool(part.tool)) return;
    const state = part.state;
    const metadata = state.status === 'pending' ? undefined : state.metadata;
    const calls = scriptCalls(metadata);
    const single = calls.length === 1 ? calls[0] : undefined;
    if (single && isOpenChamberTool(single.tool) && state.status === 'completed' && single.outcome === undefined) {
        const report = toolContentShellEnvelope(part) ?? parseOpenChamberEnvelope(state.output);
        if (report && report.action === openChamberCallSummary(single.tool, single.input)?.action) single.outcome = report.ok;
    }
    const label = single && callLabel(single, part, directory, t, agents);
    let failed = 0;
    let stopped = 0;
    let running = 0;
    const counts = new Map<string, number>();
    for (const call of calls) {
        if (callFailed(call)) failed++;
        else if (call.status === 'interrupted') stopped++;
        else if (call.status === 'running' && state.status === 'running') running++;
        if (single) continue;
        const action = openChamberCallSummary(call.tool, call.input)?.action;
        const key = action && call.outcome === true && call.status === 'completed' ? openChamberVerbKey({ action }, call.input) : undefined;
        const verb = opencodeToolVerb(call.tool);
        const name = key ? t(key) : action ?? (verb && call.status === 'completed' ? t(verb.key) : verb?.tool ?? toolDisplayName(call.tool, t));
        counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const summary = [...counts].slice(0, 4).map(([name, n]) => n > 1 ? `${name} ×${n}` : name);
    if (counts.size > 4) summary.push(t('chat.toolPart.moreToolCalls', { count: counts.size - 4 }));
    const error = metadata?.error === true || state.status === 'error';
    const issue = [
        error && t('chat.script.failed'),
        failed && `${t('chat.workStatus.subagent.failed')} ×${failed}`,
        stopped && `${t('chat.toolPart.background.stoppedLabel')} ×${stopped}`,
    ].filter(Boolean).join(' · ');
    return {
        calls, single, issue, error, running,
        title: label?.title ?? (calls.length ? t('chat.script.actions') : toolDisplayName(part.tool, t)),
        tool: single?.tool ?? part.tool,
        detail: label?.detail ?? summary.join(', '),
    };
}
