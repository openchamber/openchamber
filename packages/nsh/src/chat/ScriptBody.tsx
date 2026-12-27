import { computed, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { dispatchedSchema, parseOpenChamberEnvelope } from "@/components/chat/message/parts/openChamberToolEnvelope";
import { callFailed, callLabel, scriptPresentation } from "@/components/chat/message/parts/toolRow/scriptPresentation";
import type { ToolInput, ToolPart } from "@/lib/opencode/model";
import { dispatchInput, type ScriptCall } from "@/lib/opencode/script-calls";
import { optionalText } from "@/lib/opencode/toolInputSchemas";
import { executeScript, isOpenChamberTool, isShellTool, soleNamedCall } from "@/lib/opencode/tools";
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { t, translate } from "../lib/i18n";
import { select } from "../state/bind";
import { HighlightedCode } from "../ui/highlighted-code";
import { Icon } from "../ui/icon";
import { Disclosure } from "../ui/motion/disclosure";
import { rowTooltip } from "../ui/row-tooltip";
import { BlockBody } from "../ui/tool-block-line";
import { getToolIcon } from "../ui/tool-presentation";
import { QuietAction, SessionLinkRow } from "../ui/tool-result-parts";
import { META_TEXT, PROSE_META_TEXT, toolRowText } from "../ui/tool-row-text";
import { ToolScrollableSection } from "../ui/tool-scrollable-section";
import { StepResult } from "./StepResult";

const SHOWN_CALLS = 8;
const CODE_LINES = { backgroundColor: "transparent", padding: 0, lineHeight: 22 };

type Detail = "input" | "result" | "code";

function Code(props: { input?: ToolInput; code?: string }) {
  return (
    <ToolScrollableSection maxHeightClass="max-h-60">
      <View style={{ direction: "ltr" }}>
        <HighlightedCode language={props.input ? "json" : "javascript"} code={props.input ? JSON.stringify(props.input, null, 2) : props.code ?? ""}
          style={{ backgroundColor: "transparent" }} codeStyle={CODE_LINES} wrap />
      </View>
    </ToolScrollableSection>
  );
}

function Command(props: { text: string }) {
  return <Text class="select-text whitespace-pre-wrap break-words font-mono text-[12px] leading-[26px] text-foreground/90" style={{ writingDirection: "ltr" }}>{props.text}</Text>;
}

export function ScriptDetails(props: { id: string; input?: ToolInput; code?: string; result?: (() => JSX.Element) | null; onInspect: () => void }) {
  const shown = signal<Detail>("input");
  const open = signal(false);
  const choose = (next: Detail) => {
    props.onInspect();
    open.set(!open() || next !== shown());
    shown.set(next);
  };
  return (
    <>
      <View class="flex-row flex-wrap items-center gap-x-4">
        <If when={props.input && Object.keys(props.input).length > 0}><QuietAction label={t("chat.script.arguments")} onClick={() => choose("input")} /></If>
        <If when={Boolean(props.result)}><QuietAction label={t("chat.script.result")} onClick={() => choose("result")} /></If>
        <If when={Boolean(props.code)}><QuietAction label={t("chat.script.code")} onClick={() => choose("code")} /></If>
      </View>
      <View>
        <Disclosure id={props.id} open={open()}>
          <If when={shown() === "input"}><Code input={props.input ?? {}} /></If>
          <If when={shown() === "code"}><Code code={props.code} /></If>
          <If when={shown() === "result"}>{props.result?.() ?? null}</If>
        </Disclosure>
      </View>
    </>
  );
}

function Dispatch(props: { call: ScriptCall; output?: string }) {
  const facts = computed(() => {
    const sent = dispatchInput(props.call);
    const envelope = parseOpenChamberEnvelope(props.output);
    const reply = envelope && envelope.action === sent?.action ? envelope : null;
    const parsed = dispatchedSchema.safeParse(reply?.data);
    const target = parsed.success && (sent?.action !== "session.send" || parsed.data.sessionId === sent.id) ? parsed.data : undefined;
    return { sent, reply, target, id: target?.sessionId ?? (sent?.action === "session.send" ? sent.id : undefined) };
  });
  const session = select(useGlobalSessionsStore, (store) => {
    const { id } = facts();
    return id ? store.entityById.get(id) : undefined;
  });
  return () => {
    const { call } = props;
    const { sent, reply, target, id } = facts();
    const known = session();
    const directory = (known && resolveGlobalSessionDirectory(known)) ?? target?.directory;
    const model = target?.model;
    const ranOn = [model?.providerID && model.modelID ? `${model.providerID}/${model.modelID}` : undefined, target?.agent].filter(Boolean).join(" · ");
    return (
      <View class="min-w-0 gap-1.5">
        {id ? <SessionLinkRow sessionId={id} directory={directory} title={known?.title || target?.title || id} secondary={ranOn || directory?.split(/[/\\]/).pop()} /> : null}
        {sent?.prompt ? (
          <ToolScrollableSection maxHeightClass="max-h-60">
            <Text class={`${PROSE_META_TEXT} leading-[20px] select-text whitespace-pre-wrap break-words text-foreground`}>{sent.prompt}</Text>
          </ToolScrollableSection>
        ) : null}
        {reply?.errorMessage ? <Text class={`${META_TEXT} select-text whitespace-pre-wrap break-words text-status-error`}>{reply.errorMessage}</Text> : null}
        {sent?.action === "session.send" && call.status !== "running" && call.status !== "interrupted" && !callFailed(call) && call.outcome === undefined
          ? <Text class={`${META_TEXT} text-muted-foreground`}>{t("chat.script.unconfirmed")}</Text> : null}
      </View>
    );
  };
}

const shellCommand = (call: ScriptCall) => (isShellTool(call.tool) ? optionalText.parse(call.input.command) : undefined);

function CallRow(props: { part: ToolPart; call: ScriptCall; directory: string; onOpen: () => void; onInspect: () => void }) {
  const open = signal(false);
  const id = () => `${props.part.id}:${props.call.index}`;
  const label = computed(() => callLabel(props.call, props.part, props.directory, translate));
  const state = computed(() => {
    if (callFailed(props.call)) return { text: t("chat.workStatus.subagent.failed"), tone: "text-status-error" };
    if (props.call.status === "interrupted") return { text: t("chat.toolPart.background.stoppedLabel"), tone: "text-muted-foreground" };
    if (props.call.status === "running" && props.part.state.status === "running") return { text: t("gitView.operation.state.running"), tone: "text-status-info" };
    return null;
  });
  const toggle = () => {
    props.onInspect();
    if (!open()) props.onOpen();
    open.set(!open());
  };
  return (
    <View class="min-w-0">
      <View role="button" accessibilityState={{ expanded: open() }} onPress={toggle}
        class="group/call w-full min-w-0 flex-row items-center gap-1.5 rounded-xl py-1.5 ps-px pe-2 sm:py-1">
        <View class="relative h-5 w-3.5 shrink-0">
          <View class={`absolute inset-0 items-center justify-center text-tools-icon ${open() ? "opacity-0" : "group-hover/call:opacity-0"}`}>{getToolIcon(props.call.tool)}</View>
          <View class={`absolute inset-0 items-center justify-center text-tools-icon ${open() ? "" : "opacity-0 group-hover/call:opacity-100"}`}>
            <Icon name={open() ? "arrow-down-s" : "arrow-right-s"} class="size-3.5" />
          </View>
        </View>
        <Text class={`${toolRowText()} max-w-[45%] shrink-0 truncate whitespace-nowrap text-tools-description`}>{label().title}</Text>
        <Text class={`${toolRowText()} min-w-0 flex-1 truncate whitespace-nowrap text-tools-title`} tooltip={label().detail ? rowTooltip(<Text>{label().detail}</Text>) : undefined}>{label().detail}</Text>
        <If when={state()}>{(shown) => <Text class={`${toolRowText()} shrink-0 ${shown().tone}`}>{shown().text}</Text>}</If>
      </View>
      <Disclosure id={id()} open={open()}>
        <BlockBody onToggle={toggle}>
          <If when={dispatchInput(props.call) || shellCommand(props.call)} else={<Code input={props.call.input} />}>
            <If when={shellCommand(props.call)} else={<Dispatch call={props.call} />}>{(text) => <Command text={text()} />}</If>
            <ScriptDetails id={id()} input={props.call.input} onInspect={props.onInspect} />
          </If>
        </BlockBody>
      </Disclosure>
    </View>
  );
}

export function ScriptBody(props: { part: ToolPart; directory: string; changes: JSX.Element; onInspect: () => void }) {
  const all = signal(false);
  const opened = signal<ReadonlySet<number>>(new Set());
  const script = computed(() => scriptPresentation(props.part, props.directory, translate));
  const calls = () => script()?.calls ?? [];
  const single = () => script()?.single;
  const output = () => (props.part.state.status === "completed" ? props.part.state.output : undefined);
  const shownCalls = computed(() => (all() || calls().length <= SHOWN_CALLS ? calls() : calls().filter((call, index) =>
    index < SHOWN_CALLS || opened().has(call.index) || callFailed(call) || call.status === "interrupted" || call.status === "running")));
  const dispatched = () => {
    const call = single();
    return call && dispatchInput(call) ? call : undefined;
  };
  const command = () => {
    const call = single();
    return call && shellCommand(call);
  };
  const resultIsDetail = computed(() => {
    const call = single();
    const unstructured = call !== undefined && isOpenChamberTool(call.tool) && !parseOpenChamberEnvelope(output());
    const showFailure = call !== undefined && callFailed(call) && unstructured && output() !== "true" && output() !== "false";
    return !script()?.error && !showFailure && (dispatched() !== undefined || calls().length > 1 || unstructured);
  });
  const answered = computed((): ToolPart => {
    const { part } = props;
    const named = soleNamedCall("metadata" in part.state ? part.state.metadata : undefined);
    return named ? { ...part, tool: named.tool, state: { ...part.state, input: named.input } } : part;
  });
  const result = () => <StepResult part={answered()} directory={props.directory} />;
  const settled = () => props.part.state.status === "completed";
  return (
    <View class="min-w-0 gap-1.5">
      <If when={dispatched()}>{(call) => <Dispatch call={call()} output={output()} />}</If>
      <If when={command()}>{(text) => <Command text={text()} />}</If>
      <If when={!single()}>
        <View class="min-w-0">
          <Each of={shownCalls()} key={(call) => String(call.index)}>
            {(call) => (
              <CallRow part={props.part} call={call()} directory={props.directory} onInspect={props.onInspect}
                onOpen={() => { if (!all() && call().index >= SHOWN_CALLS) opened.set(new Set(opened()).add(call().index)); }} />
            )}
          </Each>
          <If when={shownCalls().length < calls().length}>
            <View class="pt-0.5"><QuietAction label={t("chat.toolPart.moreToolCalls", { count: calls().length - shownCalls().length })} onClick={() => { props.onInspect(); all.set(true); }} /></View>
          </If>
        </View>
      </If>
      {props.changes}
      <If when={settled() && !resultIsDetail()}>{result()}</If>
      <ScriptDetails id={props.part.id} onInspect={props.onInspect} input={single()?.input} code={executeScript(props.part.state.input)}
        result={settled() && resultIsDetail() ? result : null} />
    </View>
  );
}
