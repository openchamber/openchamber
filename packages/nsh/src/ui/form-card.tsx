import { Clipboard, effect, signal, Text, untracked, View } from "nsh";

import { acknowledgeLinks, buildFormAnswer, initialFormValues, isFieldAnswered, missingRequiredKeys, valueOf, visibleFields } from "@/components/chat/formCardState";
import type { FormValues } from "@/components/chat/formCardState";
import type { FormDraft, FormDraftScope } from "@/components/chat/formDrafts";
import { serializeFormAnswerAsMarkdown, serializeFormAsJson, serializeFormAsMarkdown } from "@/components/chat/formSerializers";
import type { FormRequest } from "@/lib/opencode/model";
import { agentUnavailableFrom, connectionLostMessage, isFormRequestNotFoundError } from "@/sync/form-request-error";
import type { RecoveredQuestion } from "@/sync/recoverable-questions";
import { useUIStore } from "@/stores/useUIStore";

import { t, translate } from "../lib/i18n";
import { memo, select } from "../state/bind";
import { FormFieldControl } from "./form-field-control";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { toast } from "./toast";
import { consentFailure, WebSearchConsentCard } from "./web-search-consent";
import type { WebSearchConsentProps } from "./web-search-consent";
import { inputColumnWidth } from "./chat-column-width";

type Operation = "reply" | "cancel";
type Answer = ReturnType<typeof buildFormAnswer>;
type Failure = { kind: "missing" } | { kind: "toast"; title: string; description?: string };

export type FormCardDrafts = {
  scope: (form: FormRequest, directory: string | undefined) => FormDraftScope;
  load: (scope: FormDraftScope) => FormDraft | null;
  save: (scope: FormDraftScope, draft: FormDraft) => void;
  drop: (scope: FormDraftScope) => void;
};

export type FormCardProps = {
  form: FormRequest;
  recovered?: RecoveredQuestion;
  inChat?: boolean;
  keepDraft?: boolean;
  directory?: string;
  consent?: WebSearchConsentProps["consent"] | null;
  isFromSubagent?: boolean;
  offline?: boolean;
  drafts?: FormCardDrafts;
  replyToForm?: (sessionId: string, formId: string, answer: Answer) => Promise<void>;
  cancelForm?: (sessionId: string, formId: string) => Promise<void>;
  sendRecoveredFormAnswer?: (recovered: RecoveredQuestion, text: string) => Promise<void>;
  cancelRecoveredForm?: (sessionId: string, formId: string) => void;
  failureOf?: (error: Error | null, operation: Operation, recovered: boolean) => Failure | null;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const ICON_BUTTON = "max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 justify-center rounded p-1 text-muted-foreground transition-colors hover:bg-interactive-hover/30 hover:text-foreground";
const FOOTER_ACTION = `max-[1025px]:pointer-coarse:min-h-9 flex-row items-center gap-1 px-2 py-1 ${META} font-medium rounded transition-colors disabled:opacity-50`;

function GenericFormCard(props: FormCardProps) {
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const fields = () => props.form.fields;
  const signature = memo(() => fields().map((field) => `${field.key}:${field.type}`).join("|"));
  const identity = memo(() => `${props.form.id}\u0000${signature()}`);
  const scope = () => {
    const recoverDirectory = props.recovered?.directory;
    if (recoverDirectory === undefined && !props.keepDraft && !props.inChat) return null;
    return props.drafts?.scope(props.form, recoverDirectory ?? props.directory) ?? null;
  };
  const stored = scope();
  const draft = stored ? props.drafts?.load(stored) : null;
  const restored = draft?.fieldsSignature === signature() ? draft : null;
  const values = signal<FormValues>(restored ? acknowledgeLinks(fields(), restored.values) : initialFormValues(fields(), { acknowledgeExternal: true }));
  const responding = signal(false);
  const answered = signal(false);
  const showErrors = signal(false);
  let savedValues = restored?.values ?? null;
  let previousIdentity = identity();

  effect(() => {
    const nextIdentity = identity();
    if (previousIdentity === nextIdentity) return;
    previousIdentity = nextIdentity;
    values.set(untracked(() => initialFormValues(fields(), { acknowledgeExternal: true })));
    responding.set(false);
    answered.set(false);
    showErrors.set(false);
  });
  effect(() => {
    const key = scope();
    if (!key) return;
    const next = props.drafts?.load(key);
    if (!next || next.values === savedValues || next.fieldsSignature !== untracked(signature)) return;
    savedValues = next.values;
    values.set(untracked(() => acknowledgeLinks(fields(), next.values)));
  });
  effect(() => {
    const key = scope();
    const signatureAtSave = signature();
    const next = values();
    const owner = props.drafts;
    if (!key || !owner || answered()) return;
    const previous = owner.load(key);
    owner.save(key, { fieldsSignature: signatureAtSave, values: next, step: previous?.fieldsSignature === signatureAtSave ? previous.step : 0 });
    savedValues = next;
  });

  const missing = () => missingRequiredKeys(fields(), values());
  const visible = () => visibleFields(fields(), values());
  const allAnswered = () => visible().every((field) => isFieldAnswered(field, values()));
  const updateValue = (key: string, patch: Partial<FormValues[string]>) => values.update((prior) => ({ ...prior, [key]: { ...valueOf(prior, key), ...patch } }));

  const respond = async (operation: Operation) => {
    const recovered = props.recovered;
    if (responding() || answered() || (props.offline && (operation === "reply" || !recovered))) return;
    if (operation === "reply") {
      if (missing().length > 0) {
        showErrors.set(true);
        return;
      }
      if (props.inChat && !allAnswered()) return;
    }
    const key = scope();
    const owner = props.drafts;
    const form = props.form;
    const identityAtStart = identity();
    const finish = () => {
      if (identityAtStart === identity()) answered.set(true);
      if (key) owner?.drop(key);
    };
    responding.set(true);
    try {
      if (operation === "reply") {
        const answer = buildFormAnswer(fields(), values());
        if (recovered && props.sendRecoveredFormAnswer) await props.sendRecoveredFormAnswer(recovered, serializeFormAnswerAsMarkdown(form, answer));
        else if (!recovered && props.replyToForm) await props.replyToForm(form.sessionID, form.id, answer);
        else return;
      } else if (recovered && props.cancelRecoveredForm) props.cancelRecoveredForm(recovered.sessionID, recovered.form.id);
      else if (!recovered && props.cancelForm) await props.cancelForm(form.sessionID, form.id);
      else return;
      finish();
    } catch (error) {
      const cause = error instanceof Error ? error : null;
      const agent = operation === "reply" ? agentUnavailableFrom(cause) : null;
      const connection = connectionLostMessage(cause, translate);
      const failure = props.failureOf?.(cause, operation, Boolean(recovered));
      if ((failure?.kind === "missing" || isFormRequestNotFoundError(error)) && (operation === "cancel" || !recovered)) finish();
      else if (failure?.kind === "toast") toast.error(failure.title, { description: failure.description });
      else if (agent) toast.error(t("chat.chatInput.toast.agentUnavailable", { agent }));
      else if (connection) toast.error(connection);
      else toast.error(t(operation === "reply" ? "chat.formCard.submitFailed" : "chat.formCard.cancelFailed"), { description: t("chat.formCard.tryAgain") });
    } finally {
      if (identityAtStart === identity()) responding.set(false);
    }
  };

  const onTextEnter = (shortcut: boolean) => {
    if (!isMobile() || shortcut) void respond("reply");
  };
  const copy = async (format: "markdown" | "json") => {
    const raw = format === "markdown" ? serializeFormAsMarkdown(props.form) : serializeFormAsJson(props.form);
    const copied = await Clipboard.writeText(raw).catch(() => "failed");
    if (copied === "failed") toast.error(t("chat.questionCard.copyFailed"));
    else toast.success(t(format === "markdown" ? "chat.questionCard.copiedMarkdown" : "chat.questionCard.copiedJson"));
  };

  const offline = () => Boolean(props.offline);
  const markdownLabel = () => t("chat.questionCard.copyMarkdown");
  const jsonLabel = () => t("chat.questionCard.copyJson");
  return (
    <If when={!answered() && fields().length > 0}>
      <View class="group w-full pb-2 items-center">
        <View testID={props.testID} class="w-full -mt-1 border border-edge-muted rounded-xl bg-muted/10" style={{ maxWidth: inputColumnWidth() }}>
          <View testID={part("header")} class="px-2 py-1.5 border-b border-edge-muted flex-row items-center gap-2">
            <Icon name="question" class="size-3.5 text-primary" />
            <Text class={`${META} font-medium text-foreground`}>{props.form.title?.trim() || t("chat.formCard.inputNeeded")}</Text>
            <If when={props.isFromSubagent}><Text class={`${MICRO} text-muted-foreground px-1.5 py-0.5 rounded bg-foreground/5`}>{t("chat.formCard.fromSubagent")}</Text></If>
            <View class="ms-auto flex-row items-center gap-0.5">
              <View testID={part("copy-markdown")} role="button" focusable accessibilityLabel={markdownLabel()} tooltip={rowTooltip(<Text>{markdownLabel()}</Text>)} class={ICON_BUTTON} onPress={() => void copy("markdown")}><Icon name="file-text" class="size-3" /></View>
              <View testID={part("copy-json")} role="button" focusable accessibilityLabel={jsonLabel()} tooltip={rowTooltip(<Text>{jsonLabel()}</Text>)} class={ICON_BUTTON} onPress={() => void copy("json")}><Icon name="code" class="size-3" /></View>
            </View>
          </View>
          <If when={props.recovered}>
            {(recovered) => <Text class={`${MICRO} bg-status-warning-background px-2 py-1.5 text-status-warning-text`}>{t(recovered().evidence === "deferred-on-send" ? "chat.formCard.deferredNotice" : "chat.formCard.recoveredNotice")}</Text>}
          </If>
          <View class="px-2 py-2 gap-1">
            <Each of={visible()} key={(field) => field.key}>
              {(field) => <FormFieldControl testID={part(field().key)} field={field()} values={values()} missing={missing()} showErrors={showErrors()} isResponding={responding()} updateValue={updateValue} enterSends={!isMobile()} onTextEnter={onTextEnter} />}
            </Each>
          </View>
          <View testID={part("footer")} class="px-2 pb-1.5 pt-1 flex-row flex-wrap items-center gap-1.5 border-t border-edge-muted">
            <View testID={part("submit")} role="button" focusable disabled={offline() || responding() || Boolean(props.inChat && !allAnswered())} class={`${FOOTER_ACTION} bg-status-success/10 text-status-success hover:bg-status-success/20`} onPress={() => void respond("reply")}>
              <Icon name="check" class="size-3" /><Text>{t("chat.formCard.submit")}</Text>
            </View>
            <View testID={part("cancel")} role="button" focusable disabled={responding() || (offline() && !props.recovered)} class={`${FOOTER_ACTION} bg-status-error/10 text-status-error hover:bg-status-error/20`} onPress={() => void respond("cancel")}>
              <Icon name="close" class="size-3" /><Text>{t("chat.formCard.cancel")}</Text>
            </View>
            <If when={showErrors() && missing().length > 0}><Text class={`${MICRO} text-status-error`}>{t("chat.formCard.missingRequired")}</Text></If>
            <If when={offline()}><Text class={`${META} text-muted-foreground`}>{t("connection.unavailable.reconnectToSubmit")}</Text></If>
            <If when={responding()}><View class="ms-auto"><View class="animate-spin size-3 border border-primary border-t-transparent rounded-full" /></View></If>
          </View>
        </View>
      </View>
    </If>
  );
}

export function FormCard(props: FormCardProps) {
  return (
    <If when={props.consent} else={<GenericFormCard {...props} />}>
      {(consent) => (
        <WebSearchConsentCard
          form={props.form}
          consent={consent()}
          testID={props.testID}
          replyToForm={props.replyToForm}
          cancelForm={props.cancelForm}
          offline={props.offline}
          failureText={(error, operation) => consentFailure(props.failureOf?.(error, operation, false), operation)}
        />
      )}
    </If>
  );
}
