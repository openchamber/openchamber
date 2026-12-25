import { signal, Text, View, windowSize } from "nsh";

import type { FormRequest } from "@/lib/opencode/model";
import type { WebSearchConsent, WebSearchConsentOption } from "@/lib/opencode/websearch";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { ComposerFloatingPanel, composerColumnPadding } from "./composer-floating-panel";
import type { FloatingPanelClearance } from "./composer-floating-panel";
import { Icon } from "./icon";
import { toast } from "./toast";
import { inputColumnWidth } from "./chat-column-width";

export type ConsentFailure = { title: string; description?: string } | null;

export type WebSearchConsentActions = {
  replyToForm?: (sessionID: string, formID: string, answer: Record<string, string>) => Promise<void>;
  cancelForm?: (sessionID: string, formID: string) => Promise<void>;
  failureText?: (error: Error | null, kind: "reply" | "cancel") => ConsentFailure;
  offline?: boolean;
};

export type WebSearchConsentProps = WebSearchConsentActions & {
  form: FormRequest;
  consent: WebSearchConsent;
  testID?: string;
};

export type WebSearchConsentDockProps = WebSearchConsentProps & {
  isFromSubagent?: boolean;
  onClearanceChange?: (clearance: FloatingPanelClearance | null) => void;
};

type ChoiceValue = "allow" | "choose" | "disable";

const isChoiceValue = (value: string): value is ChoiceValue => value === "allow" || value === "choose" || value === "disable";

const CHOICE_LABEL_KEYS = {
  allow: "chat.webSearchConsent.allow",
  choose: "chat.webSearchConsent.choose",
  disable: "chat.webSearchConsent.disable",
} as const;

const CHOICE_VARIANTS = {
  allow: "default",
  choose: "outline",
  disable: "ghost",
} as const;

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

export const consentFailure = (
  failure: { kind: "missing" } | { kind: "toast"; title: string; description?: string } | null | undefined,
  kind: "reply" | "cancel",
): ConsentFailure => {
  if (failure?.kind === "missing") return null;
  return failure ? { title: failure.title, description: failure.description } : defaultFailure(kind);
};

const defaultFailure = (kind: "reply" | "cancel"): ConsentFailure => ({
  title: t(kind === "reply" ? "chat.formCard.submitFailed" : "chat.formCard.cancelFailed"),
  description: t("chat.formCard.tryAgain"),
});

function useConsentReply(props: WebSearchConsentProps) {
  const pending = signal(false);
  let inFlight = false;
  const run = async (kind: "reply" | "cancel", work: () => Promise<void> | undefined) => {
    if (inFlight || props.offline) return;
    inFlight = true;
    pending.set(true);
    try {
      await work();
    } catch (error) {
      const failure = props.failureText ? props.failureText(error instanceof Error ? error : null, kind) : defaultFailure(kind);
      if (failure) toast.error(failure.title, failure.description ? { description: failure.description } : undefined);
    } finally {
      inFlight = false;
      pending.set(false);
    }
  };
  const answer = (value: string) => run("reply", () => props.replyToForm?.(props.form.sessionID, props.form.id, { [props.consent.fieldKey]: value }));
  const dismiss = () => run("cancel", () => props.cancelForm?.(props.form.sessionID, props.form.id));
  return { pending, answer, dismiss };
}

function ConsentBody(props: {
  consent: WebSearchConsent;
  pending: boolean;
  offline: boolean;
  onAnswer: (value: string) => void;
  onDismiss: () => void;
  testID?: string;
}) {
  const testID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const disabled = () => props.pending || props.offline;
  const renderOption = (option: WebSearchConsentOption) => {
    if (props.consent.step === "choice" && isChoiceValue(option.value)) {
      const value = option.value;
      return (
        <Button testID={testID(`option-${value}`)} variant={CHOICE_VARIANTS[value]} size="sm" disabled={disabled()} onPress={() => props.onAnswer(value)} label={t(CHOICE_LABEL_KEYS[value])} />
      );
    }
    return <Button testID={testID(`option-${option.value}`)} variant="outline" size="sm" disabled={disabled()} onPress={() => props.onAnswer(option.value)} label={option.label} />;
  };
  return (
    <View class="gap-2 px-3 pb-2 pt-1">
      <Text class={`text-muted-foreground ${META}`}>
        {props.consent.step === "choice" ? t("chat.webSearchConsent.explanation") : t("chat.webSearchConsent.providerExplanation")}
      </Text>
      <View class="flex-row flex-wrap items-center gap-1.5">
        {props.consent.options.map(renderOption)}
        <Button testID={testID("not-now")} variant="ghost" size="sm" disabled={disabled()} onPress={props.onDismiss} label={t("chat.webSearchConsent.notNow")} />
        {props.pending ? <Icon testID={testID("pending")} name="loader-4" class="size-3.5 animate-spin text-muted-foreground" /> : null}
        {props.offline ? <Text class={`text-muted-foreground ${META}`}>{t("connection.unavailable.reconnectToSubmit")}</Text> : null}
      </View>
      <Text class={`text-muted-foreground ${MICRO}`}>{t("chat.webSearchConsent.settingsHint")}</Text>
    </View>
  );
}

const consentTitle = (consent: WebSearchConsent): string =>
  consent.step === "choice" ? t("chat.webSearchConsent.title") : t("chat.webSearchConsent.providerTitle");

export function WebSearchConsentDock(props: WebSearchConsentDockProps) {
  const { pending, answer, dismiss } = useConsentReply(props);
  return (
    <ComposerFloatingPanel
      testID={props.testID}
      role="dialog"
      ariaLabel={consentTitle(props.consent)}
      onClearanceChange={props.onClearanceChange}
      header={(
        <>
          <Icon name="global" class="size-3.5 shrink-0 text-primary" />
          <Text class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{consentTitle(props.consent)}</Text>
          {props.isFromSubagent ? (
            <View class="shrink-0 rounded-[3px] bg-foreground/5 px-1.5 py-0.5">
              <Text class={`text-muted-foreground ${MICRO}`}>{t("chat.formCard.fromSubagent")}</Text>
            </View>
          ) : null}
        </>
      )}
    >
      <ConsentBody
        testID={props.testID}
        consent={props.consent}
        pending={pending()}
        offline={props.offline === true}
        onAnswer={(value) => void answer(value)}
        onDismiss={() => void dismiss()}
      />
    </ComposerFloatingPanel>
  );
}

export function WebSearchConsentCard(props: WebSearchConsentProps) {
  const { pending, answer, dismiss } = useConsentReply(props);
  const width = signal(0);
  return (
    <View testID={props.testID} class="-mt-1 w-full pb-2" onLayout={({ bounds }) => width.set(bounds.size.width)}>
      <View class="w-full self-center" style={{ maxWidth: inputColumnWidth(), paddingHorizontal: composerColumnPadding(windowSize().width, width()) }}>
        <View class="rounded-[12px] border border-oc-edge-muted bg-muted/10">
          <View class="flex-row items-center gap-2 border-b border-oc-edge-muted px-3 py-1.5">
            <Icon name="global" class="size-3.5 text-primary" />
            <Text class={`font-medium text-foreground ${META}`}>{consentTitle(props.consent)}</Text>
          </View>
          <ConsentBody
            testID={props.testID}
            consent={props.consent}
            pending={pending()}
            offline={props.offline === true}
            onAnswer={(value) => void answer(value)}
            onDismiss={() => void dismiss()}
          />
        </View>
      </View>
    </View>
  );
}
