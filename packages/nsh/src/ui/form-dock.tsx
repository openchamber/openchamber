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
import type { FloatingPanelClearance } from "./composer-floating-panel";
import { FormFieldControl } from "./form-field-control";
import { FormMarkdown } from "./form-markdown";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { consentFailure, WebSearchConsentDock } from "./web-search-consent";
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
  onClearanceChange?: (clearance: FloatingPanelClearance | null) => void;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const HEADER = "max-[1025px]:pointer-coarse:min-h-9 flex-1 min-w-0 max-[1025px]:pointer-coarse:min-w-9 flex-row items-center gap-2 text-muted-foreground transition-colors hover:text-foreground";
const GLYPH = "max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 justify-center rounded p-1 text-muted-foreground transition-colors hover:bg-interactive-hover/30 hover:text-foreground";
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
    <ComposerFloatingPanel testID={props.testID} role="region" ariaLabel={title()} compact onClearanceChange={props.onClearanceChange} header={<>
      <View testID={`${props.testID ?? "form"}-reveal`} role="button" focusable accessibilityLabel={label()} class={HEADER} onPress={() => reveal(props.first)} tooltip={<Text>{label()}</Text>}>
        <Icon name="question" class="size-3.5 text-primary" /><Icon name="arrow-up-s" class="size-4" />
        <Text class="min-w-0 shrink truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{title()}</Text>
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
        else toast.error(t("chat.formCard.cancelFailed"), { description: t("chat.formCard.tryAgain") });
      }
    } finally {
      if (live && current === generation) responding.set(false);
    }
  };

  const goNext = () => step.set(Math.min(currentStep() + 1, lastStep()));
  const isShortcut = (event: KeyEvent) => event.key === "Enter" && !event.modifiers.altGraph && (event.modifiers.control || event.modifiers.platform);
  const onTextEnter = (shortcut: boolean) => {
    if (shortcut) void respond("reply");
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

  const title = () => formTitle(props.form);
  const compact = () => collapsed() !== "open";
  const toggleLabel = () => t(compact() ? "chat.formDock.expandAria" : "chat.formDock.collapseAria");
  const offline = () => Boolean(props.offline);
  const bodyMaxHeight = () => Math.min(windowSize().height * 0.5, props.availableMaxHeight === undefined ? Number.POSITIVE_INFINITY : Math.max(120, props.availableMaxHeight - 96));
  const current = () => shown()[currentStep()];
  const currentLink = () => {
    const field = current();
    return field?.type === "external" ? field : null;
  };

  return (
    <ComposerFloatingPanel testID={props.testID} role="dialog" ariaLabel={title()} compact={compact()} holdReserve={collapsed() === "reading"} onClearanceChange={props.onClearanceChange} header={<>
      <View testID={part("toggle")} role="button" focusable accessibilityLabel={toggleLabel()} accessibilityState={{ expanded: !compact() }} tooltip={<Text>{toggleLabel()}</Text>} class={HEADER} onPress={() => collapsed.set(compact() ? "open" : props.mode === "reading" ? "reading" : "user")}>
        <Icon name="question" class="size-3.5 text-primary" /><Icon name={compact() ? "arrow-up-s" : "arrow-down-s"} class="size-4" />
        <Text class="min-w-0 shrink truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{title()}</Text>
        <If when={props.isFromSubagent?.(props.form.sessionID) ?? false}>
          <Text class={`${MICRO} shrink-0 rounded bg-foreground/5 px-1.5 py-0.5 text-muted-foreground`}>{t("chat.formCard.fromSubagent")}</Text>
        </If>
        <Text class={`${MICRO} shrink-0 tabular-nums text-muted-foreground`}>{t("chat.formDock.progress", { current: String(currentStep() + 1), total: String(shown().length) })}</Text>
      </View>
      <If when={!compact()}>
        <View role="tablist" class="shrink-0 flex-row items-center gap-1">
          <Each of={shown()} key={(field) => field.key}>
            {(field, index) => {
              const name = () => stepTitle(field(), index());
              const selected = () => currentStep() === index();
              return <View testID={part(`step-${index()}`)} role="tab" focusable accessibilityState={{ selected: selected() }} accessibilityLabel={t("chat.formDock.stepAria", { index: String(index() + 1), title: name() })} tooltip={<Text>{name()}</Text>} onPress={() => step.set(index())} class="size-4 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 items-center justify-center">
                <View class={`size-1.5 rounded-full ${selected() ? "bg-primary" : isFieldAnswered(field(), values()) ? "bg-primary/40" : "bg-foreground/15"} transition-colors`} />
              </View>;
            }}
          </Each>
        </View>
      </If>
      <Waiting count={(props.forms?.length ?? 0) - 1} />
      <Tooltip content={<Text>{t("chat.questionCard.copyMarkdown")}</Text>} sideOffset={6}><TooltipPressable testID={part("copy-markdown")} role="button" focusable accessibilityLabel={t("chat.questionCard.copyMarkdown")} class={GLYPH} onPress={() => void copy("markdown")}><Icon name="file-text" class="size-3" /></TooltipPressable></Tooltip>
      <Tooltip content={<Text>{t("chat.questionCard.copyJson")}</Text>} sideOffset={6}><TooltipPressable testID={part("copy-json")} role="button" focusable accessibilityLabel={t("chat.questionCard.copyJson")} class={GLYPH} onPress={() => void copy("json")}><Icon name="code" class="size-3" /></TooltipPressable></Tooltip>
    </>}>
      <If when={!compact()}>
        <View onKeyDown={(event) => { if (isShortcut(event)) void respond("reply"); }} onFocusIn={() => focused.set(true)} onFocusOut={() => focused.set(false)}>
          <If when={props.recovery}>
            {(recovered) => <Text class={`${MICRO} mx-1.5 mb-1 rounded bg-status-warning-background px-2 py-1.5 text-status-warning-text`}>{t(recovered().evidence === "deferred-on-send" ? "chat.formCard.deferredNotice" : "chat.formCard.recoveredNotice")}</Text>}
          </If>
          <View style={{ maxHeight: bodyMaxHeight() }}>
            <ScrollableOverlay class="px-1.5" fillContainer={false} disableHorizontal>
              <If when={currentLink()}>
                {(field) => (
                  <View class="px-1.5 py-1">
                    <Text class={`${META} font-medium text-foreground`}>{stepTitle(field(), currentStep())}</Text>
                    <If when={field().description}>
                      {(description) => <FormMarkdown content={description()} size="micro" className="mb-1 text-muted-foreground" />}
                    </If>
                    <View class="min-h-6 justify-center">
                      <View testID={part("link")} role="link" focusable onPress={() => props.openLink?.(field().url)} class="self-start flex-row items-center gap-1 text-primary hover:underline">
                        <Icon name="external-link" class="size-3" /><Text class={META}>{t("chat.formCard.openLink")}</Text>
                      </View>
                    </View>
                    <Text class={`${MICRO} mt-1 text-muted-foreground`}>{t("chat.formDock.linkInfo")}</Text>
                  </View>
                )}
              </If>
              <Each of={shown().filter((field) => field.key === current()?.key && field.type !== "external")} key={(field) => field.key}>
                {(field) => <FormFieldControl testID={part(field().key)} field={field()} values={values()} missing={missing()} showErrors={showErrors()} isResponding={responding()} updateValue={updateValue} enterSends={!mobile()} onTextEnter={onTextEnter} onNumberShortcutEnter={() => void respond("reply")} />}
              </Each>
            </ScrollableOverlay>
          </View>
          <View class="flex-row flex-wrap items-center gap-1.5 px-3 pb-2 pt-1">
            <Button testID={part("dismiss")} variant="ghost" size="xs" disabled={responding() || (offline() && !props.recovery)} onPress={() => void respond("cancel")}><Text>{t("chat.questionCard.dismiss")}</Text></Button>
            <If when={offline()}><Text class={`${META} text-muted-foreground`}>{t("connection.unavailable.reconnectToSubmit")}</Text></If>
            <If when={showErrors() && missing().length > 0}><Text class={`${MICRO} min-w-0 truncate text-status-error`}>{t("chat.formCard.missingRequired")}</Text></If>
            <View class="min-w-0 flex-1" />
            <If when={currentStep() > 0}>
              <Button testID={part("back")} variant="outline" size="xs" disabled={responding()} onPress={() => step.set(currentStep() - 1)}><Text>{t("chat.formDock.back")}</Text></Button>
            </If>
            <If when={currentStep() < lastStep()}>
              <Button testID={part("next")} variant="outline" size="xs" disabled={responding()} onPress={goNext}><Text>{t("chat.questionCard.next")}</Text></Button>
            </If>
            <If when={currentStep() >= lastStep()}>
              <Button testID={part("submit")} size="xs" disabled={offline() || responding() || !shown().every((field) => isFieldAnswered(field, values()))} onPress={() => void respond("reply")}>
                <Icon name={responding() ? "loader-4" : "check"} class={responding() ? "size-3.5 animate-spin" : "size-3.5"} /><Text>{t("chat.formCard.submit")}</Text>
              </Button>
            </If>
          </View>
        </View>
      </If>
    </ComposerFloatingPanel>
  );
}

type Shown = { kind: "pointer" | "consent" | "panel"; key: string; form: FormRequest; recovery?: RecoveredQuestion };

export function FormDock(props: FormDockProps) {
  const forms = () => props.forms ?? noForms;
  const recovered = () => props.recovered ?? noRecovered;
  const shown = (): Shown[] => {
    const live = forms()[0];
    const recovery = live ? undefined : recovered()[0];
    const form = live ?? recovery?.form;
    if (props.hidden || !form) return [];
    if (props.mode === "in-chat") return [{ kind: "pointer", key: "in-chat", form }];
    const scopeKey = JSON.stringify([props.runtimeKey, recovery?.directory ?? props.directory, form.sessionID, form.id]);
    return [live && props.consentOf?.(live) ? { kind: "consent", key: `consent:${scopeKey}`, form } : { kind: "panel", key: scopeKey, form, recovery }];
  };
  return (
    <Each of={shown()} key={(entry) => entry.key}>
      {(entry) => {
        const kind = untracked(() => entry().kind);
        if (kind === "pointer") return <Pointer {...props} first={entry().form} waitingForms={[...forms(), ...recovered().map((item) => item.form)]} />;
        if (kind === "panel") return <Panel {...props} form={entry().form} recovery={entry().recovery} scopeKey={entry().key} />;
        return (
          <If when={props.consentOf?.(entry().form)}>
            {(consent) => (
              <WebSearchConsentDock
                testID={props.testID}
                form={entry().form}
                consent={consent()}
                offline={props.offline}
                isFromSubagent={props.isFromSubagent?.(entry().form.sessionID)}
                replyToForm={props.replyToForm}
                cancelForm={props.cancelForm}
                failureText={(error, operation) => consentFailure(props.failureOf?.(error, operation, false), operation)}
                onClearanceChange={props.onClearanceChange}
              />
            )}
          </If>
        );
      }}
    </Each>
  );
}
