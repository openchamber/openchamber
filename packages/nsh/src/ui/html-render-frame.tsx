import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import type { HtmlRenderAnswerState, HtmlRenderSubmission, HtmlRenderTheme } from "@/components/chat/message/parts/htmlRender";
import { pageAnswerSummary } from "@/components/chat/uiBlocks/answer";
import type { ToolPart } from "@/lib/opencode/model";
import { renderedPage, type RenderedPageAsk } from "@/lib/opencode/tools";

import type { PageAnswer } from "../chat/page-document";
import { t } from "../lib/i18n";
import { ToolbarTooltipButton } from "./action-toolbar/action-toolbar";
import { useConfirmDialog } from "./confirm-dialog";
import { DeclinePageButton } from "./decline-page-button";
import { Dialog, DialogContent, DialogTitle } from "./dialog/dialog";
import { NoteOnlyButton, NoteToggle, ShortTextarea } from "./note-field";
import { PageAskStatus } from "./page-ask-status";
import { SharedPageCard, type SharedPageCardProps } from "./shared-page-card";
import { Spinner } from "./spinner";
import { TextSelectionMenu } from "./text-selection-menu";
import { toast } from "./toast";
import { UiPageFrame } from "./ui-page-frame";

const MIN_HEIGHT = 48;
const MAX_HEIGHT = 20_000;
const MAX_REMEMBERED_HEIGHTS = 500;
const heights = new Map<string, number>();
const META = "text-[12.5px] leading-[18px]";

type SelectionMenuProps = Parameters<typeof TextSelectionMenu>[0];

export type SandboxedHtmlPageProps = {
  html: string;
  title: string;
  partId: string;
  contained: boolean;
  height: number;
  theme?: HtmlRenderTheme;
  answerState: HtmlRenderAnswerState;
  declineLabel: string;
  onContentHeight: (height: number) => void;
  onSubmit: (submission: HtmlRenderSubmission, activated: boolean) => Promise<void>;
  onDecline: (activated: boolean) => Promise<boolean>;
  onDeclinePlaced: (placed: boolean) => void;
  onScriptError?: (errors: string[]) => void;
  testID?: string;
};

export type ShownPageProps = {
  part: ToolPart;
  resolvePageAsk?: (part: ToolPart, initial: RenderedPageAsk) => RenderedPageAsk | undefined;
  readRenderedHtml?: (part: ToolPart, html: string) => string | null;
  renderSandboxedHtml?: (props: SandboxedHtmlPageProps) => JSX.Element;
  theme?: HtmlRenderTheme;
  downloadHtml?: (title: string, html: string, theme: HtmlRenderTheme | undefined) => Promise<void>;
  answerRenderedPage?: (answer: PageAnswer) => Promise<void>;
  mergePageNote?: (submission: HtmlRenderSubmission, note: string, label: string) => HtmlRenderSubmission;
  canAnnotate?: boolean;
  isAnnotating?: boolean;
  toggleAnnotation?: (partId: string, title: string) => void;
  selectionMenuProps?: (messageId: string, contained: boolean) => SelectionMenuProps;
  isMobile?: boolean;
  pageBelow?: "page" | "block" | undefined;
  isVSCodeRuntime?: boolean;
  dispatchPageWaiting?: (partId: string) => void;
  revealNote?: (page: ViewRef) => void;
  chatActionUnavailable?: () => boolean;
  sharedPageProps?: Omit<SharedPageCardProps, "part" | "page" | "plainPage" | "testID">;
  directory?: string;
  testID?: string;
};

export function clampFrameHeight(height: number): number {
  return Number.isFinite(height) ? Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(height))) : MIN_HEIGHT;
}

export function ShownPage(props: ShownPageProps) {
  const page = computed(() => renderedPage(props.part.tool, props.part.state));
  const ask = computed(() => {
    const initial = page()?.ask;
    return initial && (props.resolvePageAsk ? props.resolvePageAsk(props.part, initial) : initial);
  });
  const share = computed(() => {
    const current = page();
    return current?.share && ask() ? { ...current, share: current.share } : null;
  });
  const PlainPage = (plain: { pageBelow?: "page" | "block" | undefined }) => (
    <>
      <If when={ask() ? page()?.ui : undefined}>
        {(source) => <UiPageFrame part={props.part} source={source()} ask={ask() ?? { kind: "show" }} directory={props.directory} answerRenderedPage={props.answerRenderedPage} dispatchPageWaiting={props.dispatchPageWaiting} chatActionUnavailable={props.chatActionUnavailable} pageBelow={plain.pageBelow} testID={props.testID} />}
      </If>
      <If when={ask() && !page()?.ui ? page()?.html : undefined}>
        {(html) => <HtmlPage {...props} pageBelow={plain.pageBelow} html={html()} title={page()?.title || t("chat.htmlRender.untitled")} ask={ask() ?? { kind: "show" }} />}
      </If>
    </>
  );
  return (
    <>
      <If when={!share()}><PlainPage pageBelow={props.pageBelow} /></If>
      <If when={share()}>
        {(shared) => <SharedPageCard available={!props.isVSCodeRuntime} {...props.sharedPageProps} part={props.part} page={shared()} plainPage={<PlainPage />} pageBelow={props.pageBelow} testID={props.testID} />}
      </If>
    </>
  );
}

function HtmlPage(props: ShownPageProps & { html: string; title: string; ask: RenderedPageAsk }) {
  const partId = () => props.part.id;
  const height = signal(heights.get(untracked(partId)) ?? MIN_HEIGHT);
  const fullscreen = signal(false);
  const containedHeight = signal(height());
  const sent = signal<HtmlRenderSubmission | null>(null);
  const writing = signal<"answer" | "decline" | "not-drawn" | null>(null);
  const settled = signal<"declined" | "not-drawn" | null>(null);
  const scriptError = signal(false);
  const reported = signal(false);
  const placed = signal<boolean | null>(null);
  const note = signal("");
  const noteOpen = signal(false);
  let pageView: ViewRef | undefined;
  const { confirm, dialog: declineDialog } = useConfirmDialog({ get cancel() { return t("dialog.common.actions.cancel"); } });
  let confirming = false;
  const loaded = () => props.readRenderedHtml ? props.readRenderedHtml(props.part, props.html) : props.html;
  const id = (suffix: string) => props.testID ? `${props.testID}-${suffix}` : suffix;
  const waiting = () => props.ask.kind === "waiting" && !sent() && !settled();
  const offline = () => props.chatActionUnavailable?.() === true;
  const disabled = () => offline() || writing() !== null || !props.answerRenderedPage;
  const notDrawn = () => !props.renderSandboxedHtml || (scriptError() && (waiting() || settled() === "not-drawn" || props.ask.kind === "not-drawn"));
  const canDisplay = () => loaded() !== null && !notDrawn();
  const summary = () => props.ask.kind === "answered" ? props.ask.summary : sent()?.summary;
  const answerState = (): HtmlRenderAnswerState => ({
    waiting: waiting() && !disabled(),
    answer: props.ask.kind === "answered" ? props.ask.data : sent()?.data ?? null,
  });
  const context = () => ({ sessionId: props.part.sessionID, callId: props.part.callID });

  const changeHeight = (value: number) => {
    const next = clampFrameHeight(value);
    const part = partId();
    heights.delete(part);
    heights.set(part, next);
    if (heights.size > MAX_REMEMBERED_HEIGHTS) {
      const oldest = heights.keys().next().value;
      if (oldest !== undefined) heights.delete(oldest);
    }
    height.set(next);
  };
  const sendReply = async (reply: HtmlRenderSubmission) => {
    const deliver = props.answerRenderedPage;
    if (!deliver || !waiting() || writing()) throw new Error(t("chat.htmlRender.answerFailed"));
    if (offline()) throw new Error(t("connection.unavailable.reconnectToSubmit"));
    writing.set("answer");
    try {
      await deliver({ ...context(), ...reply });
      sent.set(reply);
    } catch (error) {
      toast.error(t("chat.htmlRender.answerFailed"), { description: error instanceof Error ? error.message : String(error) });
      throw error;
    } finally {
      writing.set(null);
    }
  };
  const submit = (submission: HtmlRenderSubmission, activated: boolean) => {
    if (!activated || !submission.summary.trim()) return Promise.reject(new Error(t("chat.htmlRender.answerFailed")));
    const label = t("chat.uiBlock.note.label");
    if (note().trim() && !props.mergePageNote) return Promise.reject(new Error(t("chat.htmlRender.answerFailed")));
    return sendReply(props.mergePageNote?.(submission, note(), label) ?? submission);
  };
  const decline = async (activated: boolean) => {
    const deliver = props.answerRenderedPage;
    if (!activated || !deliver || !waiting() || disabled() || confirming) return false;
    const request = context();
    if (note().trim()) {
      confirming = true;
      let confirmed: boolean;
      try {
        confirmed = await confirm({
          title: t("chat.htmlRender.declineDiscardTitle"),
          message: t("chat.htmlRender.declineDiscardMessage"),
          action: t("chat.htmlRender.declineDiscardAction"),
          destructive: true,
        });
      } finally {
        confirming = false;
      }
      if (!confirmed || !waiting() || disabled() || request.sessionId !== props.part.sessionID || request.callId !== props.part.callID) return false;
    }
    writing.set("decline");
    try {
      await deliver({ ...request, declined: true });
      settled.set("declined");
      return true;
    } catch (error) {
      toast.error(t("chat.htmlRender.answerFailed"), { description: error instanceof Error ? error.message : String(error) });
      return false;
    } finally {
      writing.set(null);
    }
  };
  const reportErrors = async (errors: string[]) => {
    const deliver = props.answerRenderedPage;
    scriptError.set(true);
    if (!deliver || !waiting() || disabled() || reported()) return;
    reported.set(true);
    writing.set("not-drawn");
    try {
      await deliver({ ...context(), notDrawn: errors });
      settled.set("not-drawn");
    } catch {
      placed.set(false);
    } finally {
      writing.set(null);
    }
  };
  const noteOnly = () => {
    const trimmed = note().trim();
    if (!trimmed) return;
    const reply = { summary: pageAnswerSummary(`${t("chat.uiBlock.note.label")}: ${trimmed}`), data: { note: trimmed } };
    void sendReply(reply).catch(() => undefined);
  };
  const download = async () => {
    try {
      await props.downloadHtml?.(props.title, loaded() ?? props.html, props.theme);
    } catch {
      toast.error(t("chat.htmlRender.downloadFailed"));
    }
  };
  const canDecline = () => waiting() && (placed() === false || !props.renderSandboxedHtml);
  const showNote = () => waiting() && canDisplay();
  const openNote = (contained: boolean) => {
    noteOpen.set(true);
    if (!contained && pageView) props.revealNote?.(pageView);
  };
  const controls = (contained: boolean) => {
    const name = contained ? "fullscreen-" : "";
    return (
      <>
        {showNote() ? (
          <View testID={id(`${name}note`)} class="mt-2 gap-2">
            {noteOpen() ? (
              <ShortTextarea testID={id(`${name}note-input`)} value={note()} aria-label={t("chat.uiBlock.note.label")} placeholder={t("chat.uiBlock.note.placeholder")} disabled={writing() === "answer"} onChange={(event) => note.set(event.target.value)} rows={2} autoFocus={fullscreen() === contained} />
            ) : <NoteToggle testID={id(`${name}note-toggle`)} onOpen={() => openNote(contained)} />}
          </View>
        ) : null}
        {canDecline() || (showNote() && noteOpen()) ? (
          <View class="mt-2 flex-row flex-wrap items-center gap-2">
            {canDecline() ? <DeclinePageButton testID={id(`${name}decline`)} onDecline={() => void decline(true)} disabled={disabled()} /> : null}
            {showNote() && noteOpen() ? <NoteOnlyButton testID={id(`${name}note-send`)} outline note={note()} disabled={disabled()} onAnswer={noteOnly} /> : null}
          </View>
        ) : null}
      </>
    );
  };
  const Surface = props.renderSandboxedHtml;
  const renderDocument = (contained: boolean, html: string) => (
    <>
      {Surface ? (
        <Surface
          partId={partId()} html={html} title={props.title} contained={contained}
          height={contained ? containedHeight() : height()} theme={props.theme}
          answerState={answerState()} declineLabel={t("chat.htmlRender.decline")}
          onContentHeight={contained ? (next) => containedHeight.set(clampFrameHeight(next)) : changeHeight}
          onSubmit={submit} onDecline={decline}
          onDeclinePlaced={contained ? () => undefined : (value) => placed.set(value)}
          onScriptError={contained ? undefined : (errors) => { void reportErrors(errors); }}
          testID={id(contained ? "fullscreen-document" : "document")}
        />
      ) : null}
      {props.selectionMenuProps ? <TextSelectionMenu {...props.selectionMenuProps(props.part.messageID, contained)} /> : null}
    </>
  );
  effect(() => {
    height();
    const ask = props.ask;
    if (waiting() && ask.kind === "waiting" && !ask.later) untracked(() => props.dispatchPageWaiting?.(partId()));
  });

  return () => {
    const html = loaded();
    return (
      <View ref={(node) => { pageView = node; }} testID={props.testID} class={`group mt-2 ${props.pageBelow ? "" : "mb-2"}`}>
        {waiting() && offline() ? <Text class={`${META} text-muted-foreground`}>{t("connection.unavailable.reconnectToSubmit")}</Text> : null}
        {!props.isMobile ? (
          <View class={`h-6 flex-row items-center justify-end gap-0.5 ${props.isAnnotating ? "opacity-100" : "opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-has-focus-visible:opacity-100 pointer-coarse:opacity-100"}`}>
            {!props.isVSCodeRuntime && props.canAnnotate && canDisplay() ? <ToolbarTooltipButton id={id("annotate")} label={t("contextPanel.browser.annotate.toggle")} icon="markup" pressed={props.isAnnotating} onSelect={() => props.toggleAnnotation?.(partId(), props.title)} /> : null}
            {canDisplay() ? <ToolbarTooltipButton id={id("fullscreen")} label={t("chat.htmlRender.fullscreen")} icon="fullscreen" onSelect={() => { containedHeight.set(height()); fullscreen.set(true); }} /> : null}
            {!props.isVSCodeRuntime && props.downloadHtml ? <ToolbarTooltipButton id={id("download")} label={t("chat.htmlRender.download")} icon="download" onSelect={() => void download()} /> : null}
          </View>
        ) : null}
        {!notDrawn() ? (
          <View testID={id("frame")} class="relative" style={{ height: height() }}>
            {html === null ? <View testID={id("loading")} class={`${META} flex-row items-center gap-1 text-muted-foreground`}><Spinner class="size-3.5" /><Text>{t("chat.htmlRender.loadingImages")}</Text></View> : renderDocument(false, html)}
          </View>
        ) : <Text testID={id("not-drawn")} class={`${META} text-status-error`}>{t("chat.htmlRender.pageNotDrawn")}</Text>}
        {!props.isMobile && html !== null ? (
          <Dialog open={fullscreen()} onOpenChange={(open) => fullscreen.set(open)}>
            <DialogContent testID={id("dialog")} class="max-w-[1152px] gap-0 overflow-hidden bg-background p-0">
              <DialogTitle class="truncate px-5 py-4 pe-12">{props.title}</DialogTitle>
              {fullscreen() ? <View class="min-h-0 px-5 pb-5">{renderDocument(true, html)}{controls(true)}</View> : null}
            </DialogContent>
          </Dialog>
        ) : null}
        {controls(false)}
        <PageAskStatus testID={id("status")} ask={settled() === "not-drawn" ? { kind: "not-drawn" } : settled() === "declined" ? { kind: "declined" } : props.ask} answeredSummary={summary()} />
        {declineDialog}
      </View>
    );
  };
}
