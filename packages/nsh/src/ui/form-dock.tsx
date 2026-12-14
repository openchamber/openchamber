import { Clipboard, cleanup, effect, signal, Text, untracked, View, windowSize } from "nsh";
import type { JSX, KeyEvent } from "nsh";

import { buildFormAnswer, initialFormValues, isFieldAnswered, missingRequiredKeys, valueOf, visibleFields } from "@/components/chat/formCardState";
import type { FormValues } from "@/components/chat/formCardState";
import type { FormDraft, FormDraftScope } from "@/components/chat/formDrafts";
import { serializeFormAnswerAsMarkdown, serializeFormAsJson, serializeFormAsMarkdown } from "@/components/chat/formSerializers";
import type { FormField, FormRequest, FormValue } from "@/lib/opencode/model";
import type { RecoveredQuestion } from "@/sync/recoverable-questions";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { memo, select } from "../state/bind";
import { Button } from "./button";
import { ComposerFloatingPanel } from "./composer-floating-panel";
import { FormFieldControl } from "./form-field-control";
import { FormMarkdown } from "./form-markdown";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { WebSearchConsentDock } from "./web-search-consent";
import type { WebSearchConsentDockProps } from "./web-search-consent";

type Mode = "dock" | "reading" | "in-chat";
type Collapse = "open" | "user" | "reading";
type Answer = ReturnType<typeof buildFormAnswer>;
type Failure = { kind: "missing" } | { kind: "toast"; title: string; description?: string };
export type FormDockDrafts = {
  scope: (form: FormRequest, directory: string | undefined, runtimeKey: string) => FormDraftScope;
  load: (scope: FormDraftScope) => FormDraft | null;
  save: (scope: FormDraftScope, draft: FormDraft) => void;
  drop: (scope: FormDraftScope) => void;
};

export type FormDockProps = {
  sessionId: string | null;
  directory?: string;
  hidden: boolean;
  mode?: Mode;
  forms?: readonly FormRequest[];
  recovered?: readonly RecoveredQuestion[];
  runtimeKey?: string;
  drafts?: FormDockDrafts;
  offline?: boolean;
  isFromSubagent?: (sessionId: string) => boolean;
  consentOf?: (form: FormRequest) => WebSearchConsentDockProps["consent"] | null;
  subscribeReveal?: (ids: readonly string[], listener: (id: string) => void) => () => void;
  revealWaitingPage?: (sessionId: string, blockId: string) => void;
  replyToForm?: (sessionId: string, formId: string, answer: Answer) => Promise<void>;
  cancelForm?: (sessionId: string, formId: string) => Promise<void>;
  sendRecoveredFormAnswer?: (question: RecoveredQuestion, text: string) => Promise<void>;
  cancelRecoveredForm?: (sessionId: string, formId: string) => void;
  failureOf?: (error: Error | null, operation: "reply" | "cancel", recovered: boolean) => Failure | null;
  openLink?: (url: string) => void;
  availableMaxHeight?: number;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const HEADER = "flex-1 min-w-0 flex-row items-center gap-2 text-muted-foreground hover:text-foreground";
const GLYPH = "rounded p-1 text-muted-foreground hover:bg-interactive-hover/30 hover:text-foreground";
const noForms: readonly FormRequest[] = [];
const noRecovered: readonly RecoveredQuestion[] = [];
const formTitle = (form: FormRequest) => form.title?.trim() || t("chat.formCard.inputNeeded");
const stepTitle = (field: FormField, index: number) => field.title?.trim() || t("chat.questionCard.questionFallback", { index: String(index + 1) });

function Pointer(props: FormDockProps & { first: FormRequest; waitingForms: readonly FormRequest[] }) {
  const reveal = (form: FormRequest) => {
    if (props.sessionId) props.revealWaitingPage?.(props.sessionId, `${form.sessionID}/${form.id}`);
  };
  effect(() => {
    const forms = props.waitingForms;
    const detach = props.subscribeReveal?.(forms.map((form) => form.id), (id) => {
      const form = forms.find((item) => item.id === id);
      if (form) reveal(form);
    });
    if (detach) cleanup(detach);
  });
  const title = () => formTitle(props.first);
  const label = () => t("chat.formDock.showInChatAria");
  return (
    <ComposerFloatingPanel testID={props.testID} role="region" ariaLabel={title()} compact header={<>
      <View testID={`${props.testID ?? "form"}-reveal`} role="button" focusable accessibilityLabel={label()} class={HEADER} onPress={() => reveal(props.first)} tooltip={<Text>{label()}</Text>}>
        <Icon name="question" class="size-3.5 text-primary" /><Icon name="arrow-up-s" class="size-4" />
        <Text class="min-w-0 truncate text-[13.5px] leading-[20px] text-foreground">{title()}</Text>
      </View>
      <Waiting count={props.waitingForms.length - 1} />
    </>} />
  );
}

function Waiting(props: { count: number }) {
  return () => props.count > 0 ? <Text class={`${MICRO} shrink-0 text-muted-foreground`}>{t("chat.formDock.waiting", { count: String(props.count) })}</Text> : null;
}

type PanelProps = FormDockProps & { form: FormRequest; recovery?: RecoveredQuestion; scopeKey: string };

function Panel(props: PanelProps) {
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const mobile = select(useUIStore, (state) => state.isMobile);
  const fieldsSignature = memo(() => props.form.fields.map((field) => `${field.key}:${field.type}`).join("|"));
  const scopeIdentity = memo(() => props.scopeKey);
  const values = signal<FormValues>(initialFormValues(props.form.fields));
  const step = signal(0);
  const collapsed = signal<Collapse>(props.mode === "reading" ? "reading" : "open");
  const responding = signal(false);
  const showErrors = signal(false);
  const focused = signal(false);
  const source = () => props.drafts;
  const scope = () => source()?.scope(props.form, props.recovery?.directory ?? props.directory, props.runtimeKey ?? "");
  let generation = 0;
  let live = true;
  cleanup(() => { live = false; });

  let previousScope = props.scopeKey;
  effect(() => {
    const identity = scopeIdentity();
    const signature = fieldsSignature();
    untracked(() => {
      if (previousScope !== identity) {
        collapsed.set(props.mode === "reading" ? "reading" : "open");
        previousScope = identity;
      }
      const key = scope();
      const draft = key ? source()?.load(key) : null;
      const restore = draft?.fieldsSignature === signature ? draft : null;
      generation += 1;
      values.set(restore?.values ?? initialFormValues(props.form.fields));
      step.set(restore?.step ?? 0);
      showErrors.set(false);
      responding.set(false);
    });
  });
  effect(() => {
    const key = scope();
    if (key) source()?.save(key, { fieldsSignature: fieldsSignature(), values: values(), step: step() });
  });
  let wasReading = props.mode === "reading";
  effect(() => {
    const reading = props.mode === "reading";
    if (wasReading === reading) return;
    wasReading = reading;
    if (reading && collapsed() === "open" && !focused()) collapsed.set("reading");
    if (!reading && collapsed() === "reading") collapsed.set("open");
  });
  effect(() => {
    const detach = props.subscribeReveal?.((props.forms ?? noForms).map((form) => form.id), () => collapsed.set("open"));
    if (detach) cleanup(detach);
  });

  const updateValue = (key: string, patch: Partial<FormValues[string]>) => values.update((previous) => ({ ...previous, [key]: { ...valueOf(previous, key), ...patch } }));
  const shown = () => visibleFields(props.form.fields, values());
  const lastStep = () => Math.max(0, shown().length - 1);
  const currentStep = () => Math.min(step(), lastStep());
  const missing = () => missingRequiredKeys(props.form.fields, values());
  effect(() => {
    const field = shown()[currentStep()];
    if (field?.type === "external" && !valueOf(values(), field.key).acknowledged) updateValue(field.key, { acknowledged: true });
  });

  const respond = async (operation: "reply" | "cancel") => {
    const recovery = props.recovery;
    if (responding() || (props.offline && (operation === "reply" || !recovery))) return;
    const form = props.form;
    if (operation === "reply" && missing().length > 0) {
      showErrors.set(true);
      const index = shown().findIndex((field) => missing().includes(field.key));
      if (index >= 0) step.set(index);
      return;
    }
    const key = scope();
    const owner = source();
    const current = generation;
    const drop = () => { if (key) owner?.drop(key); };
    responding.set(true);
    try {
      if (operation === "reply") {
        const answer: Record<string, FormValue> = buildFormAnswer(form.fields, values());
        if (recovery && props.sendRecoveredFormAnswer) await props.sendRecoveredFormAnswer(recovery, serializeFormAnswerAsMarkdown(form, answer));
        else if (!recovery && props.replyToForm) await props.replyToForm(form.sessionID, form.id, answer);
        else return;
      } else if (recovery && props.cancelRecoveredForm) props.cancelRecoveredForm(recovery.sessionID, form.id);
      else if (!recovery && props.cancelForm) await props.cancelForm(form.sessionID, form.id);
      else return;
      drop();
    } catch (error) {
      const failure = props.failureOf?.(error instanceof Error ? error : null, operation, Boolean(recovery));
      if (failure?.kind === "missing" && !recovery) drop();
      else if (live && current === generation) {
        if (failure?.kind === "toast") toast.error(failure.title, { description: failure.description });
        else if (operation === "reply") toast.error(t("chat.formCard.submitFailed"), { description: t("chat.formCard.tryAgain") });
        else toast.error(t("chat.formCard.cancelFailed"));
      }
    } finally {
      if (live && current === generation) responding.set(false);
    }
  };

  const goNext = () => step.set(Math.min(currentStep() + 1, lastStep()));
  const isShortcut = (event: KeyEvent) => event.key === "Enter" && !event.modifiers.altGraph && (event.modifiers.control || event.modifiers.platform);
  const onTextKeyDown = (event: KeyEvent) => {
    if (event.key !== "Enter" || event.modifiers.shift) return;
    if (isShortcut(event)) void respond("reply");
    else if (!mobile()) {
      if (currentStep() >= lastStep()) void respond("reply");
      else goNext();
    }
  };
  const copy = async (format: "markdown" | "json") => {
    const raw = format === "markdown" ? serializeFormAsMarkdown(props.form) : serializeFormAsJson(props.form);
    try {
      if (await Clipboard.writeText(raw) !== "failed") {
        toast.success(t(format === "markdown" ? "chat.questionCard.copiedMarkdown" : "chat.questionCard.copiedJson"));
        return;
      }
    } catch {
      toast.error(t("chat.questionCard.copyFailed"));
      return;
    }
    toast.error(t("chat.questionCard.copyFailed"));
  };

  const fieldBody = (field: FormField | undefined, index: number): JSX.Element => {
    if (!field) return null;
    if (field.type === "external") return (
      <View class="px-1.5 py-1">
        <Text class={`${META} font-medium text-foreground`}>{stepTitle(field, index)}</Text>
        {field.description ? <FormMarkdown content={field.description} size="micro" className="mb-1 text-muted-foreground" /> : null}
        <View testID={part("link")} role="link" focusable onPress={() => props.openLink?.(field.url)} class="self-start flex-row items-center gap-1 text-primary hover:underline">
          <Icon name="external-link" class="size-3" /><Text class={META}>{t("chat.formCard.openLink")}</Text>
        </View>
        <Text class={`${MICRO} mt-1 text-muted-foreground`}>{t("chat.formDock.linkInfo")}</Text>
      </View>
    );
    return <FormFieldControl testID={part(field.key)} field={field} values={values()} missing={missing()} showErrors={showErrors()} isResponding={responding()} updateValue={updateValue} onTextKeyDown={onTextKeyDown} />;
  };

  return () => {
    const title = formTitle(props.form);
    const compact = collapsed() !== "open";
    const label = t(compact ? "chat.formDock.expandAria" : "chat.formDock.collapseAria");
    const fields = shown();
    const index = currentStep();
    const busy = responding();
    const offline = Boolean(props.offline);
    const recovered = props.recovery;
    const bodyHeight = props.availableMaxHeight === undefined ? undefined : Math.max(120, props.availableMaxHeight - 96);
    return (
      <ComposerFloatingPanel testID={props.testID} role="dialog" ariaLabel={title} compact={compact} holdReserve={collapsed() === "reading"} header={<>
        <View testID={part("toggle")} role="button" focusable accessibilityLabel={label} accessibilityState={{ expanded: !compact }} tooltip={<Text>{label}</Text>} class={HEADER} onPress={() => collapsed.set(compact ? "open" : props.mode === "reading" ? "reading" : "user")}>
          <Icon name="question" class="size-3.5 text-primary" /><Icon name={compact ? "arrow-up-s" : "arrow-down-s"} class="size-4" />
          <Text class="min-w-0 truncate text-[13.5px] leading-[20px] text-foreground">{title}</Text>
          {props.isFromSubagent?.(props.form.sessionID) ? <Text class={`${MICRO} shrink-0 rounded bg-foreground/5 px-1.5 py-0.5 text-muted-foreground`}>{t("chat.formCard.fromSubagent")}</Text> : null}
          <Text class={`${MICRO} shrink-0 tabular-nums text-muted-foreground`}>{t("chat.formDock.progress", { current: String(index + 1), total: String(fields.length) })}</Text>
        </View>
        {compact ? null : <View role="tablist" class="shrink-0 flex-row items-center gap-1">
          {fields.map((field, i) => {
            const name = stepTitle(field, i);
            return <View testID={part(`step-${i}`)} role="tab" focusable accessibilityState={{ selected: index === i }} accessibilityLabel={t("chat.formDock.stepAria", { index: String(i + 1), title: name })} tooltip={<Text>{name}</Text>} onPress={() => step.set(i)} class="size-4 items-center justify-center">
              <View class={`size-1.5 rounded-full ${index === i ? "bg-primary" : isFieldAnswered(field, values()) ? "bg-primary/40" : "bg-foreground/15"}`} />
            </View>;
          })}
        </View>}
        <Waiting count={(props.forms?.length ?? 0) - 1} />
        <Tooltip content={<Text>{t("chat.questionCard.copyMarkdown")}</Text>} sideOffset={6}><View testID={part("copy-markdown")} role="button" focusable accessibilityLabel={t("chat.questionCard.copyMarkdown")} class={GLYPH} onPress={() => void copy("markdown")}><Icon name="file-text" class="size-3" /></View></Tooltip>
        <Tooltip content={<Text>{t("chat.questionCard.copyJson")}</Text>} sideOffset={6}><View testID={part("copy-json")} role="button" focusable accessibilityLabel={t("chat.questionCard.copyJson")} class={GLYPH} onPress={() => void copy("json")}><Icon name="code" class="size-3" /></View></Tooltip>
      </>}>
        {compact ? null : <View onKeyDown={(event) => { if (isShortcut(event)) void respond("reply"); }} onFocusIn={() => focused.set(true)} onFocusOut={() => focused.set(false)}>
          {recovered ? <Text class={`${MICRO} mx-1.5 mb-1 rounded bg-status-warning-background px-2 py-1.5 text-status-warning-text`}>{t(recovered.evidence === "deferred-on-send" ? "chat.formCard.deferredNotice" : "chat.formCard.recoveredNotice")}</Text> : null}
          <View style={{ maxHeight: Math.min(windowSize().height * 0.5, bodyHeight ?? Number.POSITIVE_INFINITY) }}>
            <ScrollableOverlay class="px-1.5" fillContainer={false} disableHorizontal>
              {fieldBody(fields[index], index)}
            </ScrollableOverlay>
          </View>
          <View class="flex-row flex-wrap items-center gap-1.5 px-3 pb-2 pt-1">
            <Button testID={part("dismiss")} variant="ghost" size="xs" disabled={busy || (offline && !recovered)} onPress={() => void respond("cancel")}><Text>{t("chat.questionCard.dismiss")}</Text></Button>
            {offline ? <Text class={`${META} text-muted-foreground`}>{t("connection.unavailable.reconnectToSubmit")}</Text> : null}
            {showErrors() && missing().length > 0 ? <Text class={`${MICRO} min-w-0 truncate text-status-error`}>{t("chat.formCard.missingRequired")}</Text> : null}
            <View class="min-w-0 flex-1" />
            {index > 0 ? <Button testID={part("back")} variant="outline" size="xs" disabled={busy} onPress={() => step.set(index - 1)}><Text>{t("chat.formDock.back")}</Text></Button> : null}
            {index < lastStep() ? <Button testID={part("next")} variant="outline" size="xs" disabled={busy} onPress={goNext}><Text>{t("chat.questionCard.next")}</Text></Button> : (
              <Button testID={part("submit")} size="xs" disabled={offline || busy || !fields.every((field) => isFieldAnswered(field, values()))} onPress={() => void respond("reply")}>
                <Icon name={busy ? "loader-4" : "check"} class={busy ? "size-3.5 animate-spin" : "size-3.5"} /><Text>{t("chat.formCard.submit")}</Text>
              </Button>
            )}
          </View>
        </View>}
      </ComposerFloatingPanel>
    );
  };
}

export function FormDock(props: FormDockProps) {
  return () => {
    const forms = props.forms ?? noForms;
    const recovered = props.recovered ?? noRecovered;
    const live = forms[0];
    const recovery = live ? undefined : recovered[0];
    const first = live ?? recovery?.form;
    if (props.hidden || !first) return null;
    if (props.mode === "in-chat") return <Pointer {...props} first={first} waitingForms={[...forms, ...recovered.map((item) => item.form)]} />;
    const consent = live ? props.consentOf?.(live) : null;
    if (consent) return <WebSearchConsentDock testID={props.testID} form={first} consent={consent} offline={props.offline} isFromSubagent={props.isFromSubagent?.(first.sessionID)} replyToForm={props.replyToForm} cancelForm={props.cancelForm} />;
    const scopeKey = JSON.stringify([props.runtimeKey, recovery?.directory ?? props.directory, first.sessionID, first.id]);
    return <Panel {...props} form={first} recovery={recovery} scopeKey={scopeKey} />;
  };
}
