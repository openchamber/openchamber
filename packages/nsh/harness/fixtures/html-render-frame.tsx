import { effect, host, platform, signal, Text, untracked, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ShownPage, type SandboxedHtmlPageProps, type ShownPageProps } from "../../src/ui/html-render-frame";
import { ANSWER_TEXT, FRAME_UNIT, PAGE_TEXT, frameState, makePart, type FrameState } from "../../src/ui/html-render-frame.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function SamplePage(props: SandboxedHtmlPageProps & { state: FrameState }) {
  effect(() => {
    const state = props.state;
    untracked(() => {
      props.onDeclinePlaced(Boolean(state.hasButton));
      props.onContentHeight(state.hasButton ? 72 : 48);
      if (state.scriptError) props.onScriptError?.(["Fixture script failed"]);
    });
  });
  return (
    <View testID={props.testID} class="w-full p-2" style={{ height: props.height }}>
      {!props.state.scriptError ? <Text class="text-sm leading-[20px]">{PAGE_TEXT}</Text> : null}
      {props.state.hasButton ? (
        <View class="flex-row gap-1.5">
          <Button testID={`${props.testID}-answer`} label={ANSWER_TEXT} disabled={!props.answerState.waiting} onPress={() => void props.onSubmit({ summary: ANSWER_TEXT, data: { layout: "b" } }, true).catch(() => undefined)} />
          {props.answerState.waiting ? <Button testID={`${props.testID}-decline`} label={props.declineLabel} onPress={() => props.onDecline(true)} /> : null}
        </View>
      ) : null}
    </View>
  );
}

const mergeNote: NonNullable<ShownPageProps["mergePageNote"]> = (submission, note, label) => {
  const text = note.trim();
  return text ? { summary: `${submission.summary}\n${label}: ${text}`, data: { layout: "b", note: text } } : submission;
};

export function HtmlRenderFrameFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = frameState(String(host.params.unit ?? ""));
  const part = makePart(state);
  const annotation = signal(false);
  const ready = signal(!state.locale);
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  return () => ready() ? (
    <View testID="fixture" class="self-start bg-background p-2" style={{ width: state.width ?? 600, direction: state.locale === "ar" ? "rtl" : "ltr" }}>
      <ShownPage
        testID={FRAME_UNIT}
        part={part}
        resolvePageAsk={(_, ask) => ask.kind === "later" ? { kind: "waiting", later: true } : ask}
        readRenderedHtml={(_, html) => state.pendingImages ? null : html}
        renderSandboxedHtml={(props) => <SamplePage {...props} state={state} />}
        isMobile={state.mobile}
        isVSCodeRuntime={state.vscode}
        canAnnotate
        isAnnotating={annotation()}
        toggleAnnotation={(id, title) => { probe(`annotate:${id}:${title}`)(); annotation.set(!annotation()); }}
        downloadHtml={(title, html) => { probe(`download:${title}:${html.includes(PAGE_TEXT)}`)(); return Promise.resolve(); }}
        chatActionUnavailable={() => state.offline === true}
        mergePageNote={mergeNote}
        answerRenderedPage={(answer) => {
          probe(`answer:${JSON.stringify(answer)}`)();
          return state.rejectAnswer ? Promise.reject(new Error("Fixture rejected the answer")) : Promise.resolve();
        }}
        dispatchPageWaiting={(id) => probe(`waiting:${id}`)()}
      />
      <Toaster />
    </View>
  ) : null;
}
