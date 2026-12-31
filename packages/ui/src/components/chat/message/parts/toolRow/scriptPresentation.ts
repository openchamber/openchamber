import type { useI18n } from '@/lib/i18n';
import type { Agent, ToolPart } from '@/lib/opencode/model';
import { OPENCODE_TOOLS, isExecuteTool, isOpenChamberTool, openChamberCallSummary } from '@/lib/opencode/tools';
import { dispatchInput, scriptCalls, type ScriptCall } from '@/lib/opencode/script-calls';
import { optionalText } from '@/lib/opencode/toolInputSchemas';
import { toolContentShellEnvelope } from '@/lib/opencode/toolContentShells';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { openChamberVerbKey, parseOpenChamberEnvelope } from '../openChamberToolEnvelope';
import { opencodeToolVerb } from '../opencodeToolResult';
import { getToolDescription, toolDisplayName } from './toolDescriptions';

type Translate = ReturnType<typeof useI18n>['t'];
type AgentCatalog = readonly Pick<Agent, 'name' | 'displayName' | 'native'>[];

const SHOWN_KINDS = 4;

export function callFailed(call: ScriptCall) {
    return call.status === 'error' || call.outcome === false;
}

function namesOutcome(call: ScriptCall, running: boolean) {
    return call.status === 'completed' ? call.outcome === true : running && call.status === 'running';
}

export function callLabel(call: ScriptCall, part: ToolPart, directory: string, t: Translate, agents: AgentCatalog) {
    const { tool, input, metadata } = call;
    const info = openChamberCallSummary(tool, input);
    const verb = opencodeToolVerb(tool);
    const sent = dispatchInput(call);
    const target = sent?.action === 'session.send' && sent.id
        ? useGlobalSessionsStore.getState().entityById.get(sent.id)?.title ?? sent.id : undefined;
    const action = info?.action;
    const running = part.state.status === 'running' && call.status === 'running' && !callFailed(call);
    const key = action && namesOutcome(call, running) ? openChamberVerbKey({ action }, input) : undefined;
    const state = { ...part.state, input, metadata };
    const detail = target ?? (info && sent ? undefined : info?.detail)
        ?? (!info && !isExecuteTool(tool) ? getToolDescription({ ...part, tool, state }, state, directory, t, agents) : '');
    const operation = key ? t(key) : verb ? (call.status === 'completed' || running ? t(verb.key) : verb.tool) : action;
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
    let current: string | undefined;
    for (const call of calls) {
        const isRunning = call.status === 'running' && state.status === 'running' && !callFailed(call);
        if (callFailed(call)) failed++;
        else if (call.status === 'interrupted') stopped++;
        else if (isRunning) running++;
        if (single) continue;
        const action = openChamberCallSummary(call.tool, call.input)?.action;
        const key = action && namesOutcome(call, isRunning) ? openChamberVerbKey({ action }, call.input) : undefined;
        const verb = opencodeToolVerb(call.tool);
        const name = key ? t(key) : action ?? (verb && (call.status === 'completed' || isRunning) ? t(verb.key) : verb?.tool ?? toolDisplayName(call.tool, t));
        counts.set(name, (counts.get(name) ?? 0) + 1);
        if (isRunning) current = name;
    }
    const kinds = [...counts];
    const currentIndex = kinds.findIndex(([name]) => name === current);
    const shown = currentIndex < SHOWN_KINDS ? kinds.slice(0, SHOWN_KINDS) : [...kinds.slice(0, SHOWN_KINDS - 1), kinds[currentIndex]];
    const summary = shown.map(([name, n]) => n > 1 ? `${name} ×${n}` : name);
    if (counts.size > SHOWN_KINDS) summary.push(t('chat.toolPart.moreToolCalls', { count: counts.size - SHOWN_KINDS }));
    const error = metadata?.error === true || state.status === 'error';
    const issue = [
        error && t('chat.script.failed'),
        failed && `${t('chat.workStatus.subagent.failed')} ×${failed}`,
        stopped && `${t('chat.toolPart.background.stoppedLabel')} ×${stopped}`,
    ].filter(Boolean).join(' · ');
    return {
        calls, single, issue, error, running,
        title: label?.title ?? (calls.length ? t('chat.script.actions') : toolDisplayName(part.tool, t)),
        tool: single?.tool ?? OPENCODE_TOOLS.execute,
        detail: label?.detail ?? summary.join(', '),
    };
}
