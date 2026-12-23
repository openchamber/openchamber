import React from 'react';
import { HighlightedCode } from '@/components/code/HighlightedCode';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { executeScript, isOpenChamberTool, isShellTool } from '@/lib/opencode/tools';
import { dispatchInput, type ScriptCall } from '@/lib/opencode/script-calls';
import { optionalText } from '@/lib/opencode/toolInputSchemas';
import type { Agent, ToolInput, ToolPart } from '@/lib/opencode/model';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useChatTranscriptDirectory } from '@/components/chat/chatColumnSession';
import { selectConfigAgentsForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { agentLabelById } from '@/lib/agentLabel';
import { FOLD_DURATION_S, HeightMotion, prefersReducedMotion } from '../../../engine/heightMotion';
import { BlockBody } from '../BlockLine';
import { QuietAction, SessionLinkRow } from '../ToolResultParts';
import { dispatchedSchema, parseOpenChamberEnvelope } from '../openChamberToolEnvelope';
import { getToolIcon } from '../toolPresentation';
import { callFailed, callLabel, scriptPresentation } from './scriptPresentation';
import { CODE_TAG_PROPS, TOOL_COLLAPSED_CUSTOM_STYLE, TOOL_ROW_DESCRIPTION_CLASS } from './toolRowStyles';
import { ToolScrollableSection } from './ToolScrollableSection';

export function Reveal({ open, children }: React.PropsWithChildren<{ open: boolean }>) {
    const [present, setPresent] = React.useState(open);
    const host = React.useRef<HTMLDivElement>(null);
    const motion = React.useRef<HeightMotion | null>(null);
    const previous = React.useRef(open);
    React.useLayoutEffect(() => () => motion.current?.finish(), []);
    React.useLayoutEffect(() => {
        const element = host.current;
        if (!element || previous.current === open) return;
        previous.current = open;
        if (prefersReducedMotion()) {
            setPresent(open);
            element.style.height = '';
            element.style.overflow = '';
            return;
        }
        if (motion.current) {
            if (open) motion.current.show();
            else motion.current.hide();
            return;
        }
        if (open) setPresent(true);
        motion.current = new HeightMotion({
            element, from: open ? 0 : null, open, durationS: FOLD_DURATION_S, fold: true,
            natural: () => element.firstElementChild?.getBoundingClientRect().height ?? 0,
            viewport: () => null,
            onRest: (shown) => {
                motion.current = null;
                setPresent(shown);
            },
        });
    }, [open]);
    return <div ref={host} inert={!open}>{open || present ? <div className="flow-root">{children}</div> : null}</div>;
}

function Code({ input, code }: { input?: ToolInput; code?: string }) {
    return <ToolScrollableSection maxHeightClass="max-h-60" className="tool-input-surface">
        <div dir="ltr">
            <HighlightedCode language={input ? 'json' : 'javascript'} code={input ? JSON.stringify(input, null, 2) : code ?? ''}
                style={TOOL_COLLAPSED_CUSTOM_STYLE} codeStyle={CODE_TAG_PROPS.style} wrap />
        </div>
    </ToolScrollableSection>;
}

export function ScriptDetails({ input, code, result }: { input?: ToolInput; code?: string; result?: React.ReactNode }) {
    const { t } = useI18n();
    const [tab, setTab] = React.useState<'input' | 'result' | 'code'>();
    const [open, setOpen] = React.useState(false);
    const select = (next: NonNullable<typeof tab>) => {
        setOpen(!open || next !== tab);
        setTab(next);
    };
    return <>
        <div className="flex flex-wrap items-center gap-x-4">
            {input && Object.keys(input).length ? <QuietAction label={t('chat.script.arguments')} onClick={() => select('input')} /> : null}
            {result ? <QuietAction label={t('chat.script.result')} onClick={() => select('result')} /> : null}
            {code ? <QuietAction label={t('chat.script.code')} onClick={() => select('code')} /> : null}
        </div>
        <Reveal open={open}>
            {tab === 'input' ? <Code input={input} /> : tab === 'code' ? <Code code={code} /> : tab === 'result' ? result : null}
        </Reveal>
    </>;
}

const NO_AGENTS: Agent[] = [];

function Dispatch({ call, output }: { call: ScriptCall; output?: string }) {
    const { t } = useI18n();
    const sent = dispatchInput(call);
    const envelope = parseOpenChamberEnvelope(output);
    const reply = envelope && envelope.action === sent?.action ? envelope : null;
    const parsed = dispatchedSchema.safeParse(reply?.data);
    const target = parsed.success && (sent?.action !== 'session.send' || parsed.data.sessionId === sent.id) ? parsed.data : undefined;
    const id = target?.sessionId ?? (sent?.action === 'session.send' ? sent.id : undefined);
    const session = useGlobalSessionsStore((store) => id ? store.entityById.get(id) : undefined);
    const directory = (session && resolveGlobalSessionDirectory(session)) ?? target?.directory;
    const agents = useConfigStore((store) => directory ? selectConfigAgentsForDirectory(store, directory) : NO_AGENTS);
    const model = target?.model;
    const secondary = [model?.providerID && model.modelID ? `${model.providerID}/${model.modelID}` : undefined, target?.agent ? agentLabelById(agents, target.agent, t) : undefined].filter(Boolean).join(' · ');
    return <div className="space-y-1.5">
        {id ? <SessionLinkRow sessionId={id} directory={directory} title={session?.title || target?.title || id} secondary={secondary || directory?.split(/[/\\]/).pop()} /> : null}
        {sent?.prompt ? <ToolScrollableSection maxHeightClass="max-h-60">
            <div dir="auto" className="tool-prose-text oc-ui-start-align whitespace-pre-wrap break-words text-foreground">{sent.prompt}</div>
        </ToolScrollableSection> : null}
        {reply?.errorMessage ? <div className="typography-meta whitespace-pre-wrap break-words text-[var(--status-error)]">{reply.errorMessage}</div> : null}
        {sent?.action === 'session.send' && call.status !== 'running' && call.status !== 'interrupted' && !callFailed(call) && call.outcome === undefined
            ? <div className="typography-meta text-muted-foreground">{t('chat.script.unconfirmed')}</div> : null}
    </div>;
}

function useTranscriptAgents() {
    const directory = useChatTranscriptDirectory();
    return useConfigStore((store) => selectConfigAgentsForDirectory(store, directory));
}

function CallRow({ part, call, directory, onOpen }: { part: ToolPart; call: ScriptCall; directory: string; onOpen: () => void }) {
    const { t } = useI18n();
    const [open, setOpen] = React.useState(false);
    const agents = useTranscriptAgents();
    const { title, detail } = callLabel(call, part, directory, t, agents);
    const failed = callFailed(call);
    const running = call.status === 'running' && part.state.status === 'running';
    const stopped = call.status === 'interrupted';
    const command = isShellTool(call.tool) ? optionalText.parse(call.input.command) : undefined;
    const toggle = () => {
        if (!open) onOpen();
        setOpen(!open);
    };
    return <div>
        <button type="button" aria-expanded={open} onClick={toggle}
            className={`group/call flex w-full min-w-0 items-center gap-1.5 rounded-xl py-1.5 ps-px pe-2 text-start sm:py-1 ${TOOL_ROW_DESCRIPTION_CLASS}`}>
            <span className="flex h-5 w-3.5 shrink-0 items-center text-[var(--tools-icon)]">
                {!open ? <span className="group-hover/call:hidden">{getToolIcon(call.tool)}</span> : null}
                <Icon name={open ? 'arrow-down-s' : 'arrow-right-s'} className={open ? 'size-3.5' : 'hidden size-3.5 group-hover/call:block'} />
            </span>
            <span className="max-w-[45%] truncate text-[var(--tools-description)]">{title}</span>
            <bdi className="min-w-0 flex-1 truncate text-[var(--tools-title)]" title={detail}>{detail}</bdi>
            {failed ? <span className="shrink-0 text-[var(--status-error)]">{t('chat.workStatus.subagent.failed')}</span>
                : stopped ? <span className="shrink-0 text-muted-foreground">{t('chat.toolPart.background.stoppedLabel')}</span>
                    : running ? <span className="shrink-0 text-[var(--status-info)]">{t('gitView.operation.state.running')}</span> : null}
        </button>
        <Reveal open={open}>
            <BlockBody onToggle={toggle}>
                {dispatchInput(call) ? <><Dispatch call={call} /><ScriptDetails input={call.input} /></>
                    : command
                        ? <><pre dir="ltr" className="typography-code whitespace-pre-wrap break-words">{command}</pre><ScriptDetails input={call.input} /></>
                        : <Code input={call.input} />}
            </BlockBody>
        </Reveal>
    </div>;
}

export function ScriptBody({ part, directory, result, changes, onInspect }: {
    part: ToolPart; directory: string; result: React.ReactNode; changes: React.ReactNode; onInspect?: () => void;
}) {
    const { t } = useI18n();
    const [all, setAll] = React.useState(false);
    const [inspected, setInspected] = React.useState<ReadonlySet<number>>(() => new Set());
    const agents = useTranscriptAgents();
    const script = scriptPresentation(part, directory, t, agents);
    if (!script) return null;
    const { calls, single, error } = script;
    const output = 'output' in part.state ? part.state.output : undefined;
    const dispatch = single && dispatchInput(single);
    const command = single && isShellTool(single.tool) ? optionalText.parse(single.input.command) : undefined;
    const unstructured = single && isOpenChamberTool(single.tool) && !parseOpenChamberEnvelope(output);
    const showFailure = single && callFailed(single) && unstructured && output !== 'true' && output !== 'false';
    const hideOutput = !error && !showFailure && (dispatch || calls.length > 1 || unstructured);
    const limit = 8;
    const visible = all || calls.length <= limit ? calls : calls.filter((call, i) =>
        i < limit || inspected.has(call.index) || callFailed(call) || call.status === 'interrupted' || call.status === 'running');
    return <div className="space-y-1.5" onClickCapture={onInspect}>
        {single && dispatch ? <Dispatch call={single} output={output} /> : null}
        {command ? <pre dir="ltr" className="typography-code whitespace-pre-wrap break-words">{command}</pre> : null}
        {!single ? <div>
            {visible.map((call) => <CallRow key={call.index} part={part} directory={directory} call={call}
                onOpen={() => {
                    if (!all && call.index >= limit) setInspected(previous => new Set(previous).add(call.index));
                }} />)}
            {visible.length < calls.length ? <QuietAction label={t('chat.toolPart.moreToolCalls', { count: calls.length - visible.length })} onClick={() => setAll(true)} /> : null}
        </div> : null}
        {changes}
        {!hideOutput ? result : null}
        <ScriptDetails input={single?.input} result={hideOutput ? result : null} code={executeScript(part.state.input)} />
    </div>;
}
