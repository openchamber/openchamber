import { computed, effect, Scroll, signal, Text, untracked, View } from "nsh";
import type { ViewRef } from "nsh";
import { Input } from "nsh/base";

import type { ToolPart } from "@/lib/opencode/model";
import type { RequestedSecret, RequestedSecretRun } from "@/lib/opencode/tools";
import type { answerSecretRequest, forgetSavedSecret, readSecretRunFields, SecretRunFields } from "@/lib/secretRequestAnswer";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { FIELD_SURFACE, FieldEdges } from "./input/input";
import { rowTooltip } from "./row-tooltip";
import { Select } from "./select";
import { toast } from "./toast";
import ToolPartRow from "./tool-part";

type Answer = Parameters<typeof answerSecretRequest>[0];
type RunAnswer = Extract<Answer, { values: Record<string, string> }>;
type CardProps = {
  part: ToolPart;
  directory?: string;
  remote?: boolean;
  offline?: boolean;
  callWaiting?: boolean;
  onPageWaiting?: (node: ViewRef, partId: string) => void;
  answerSecretRequest?: typeof answerSecretRequest;
  readSecretRunFields?: typeof readSecretRunFields;
  forgetSavedSecret?: typeof forgetSavedSecret;
  marginClass?: string;
  inChat?: boolean;
  testID?: string;
};
const RETRY_MS = 2_000;
const tile = "bg-foreground/4 dark:bg-foreground/3";
const cardClass = (props: CardProps) => `${tile} ${props.marginClass ?? "my-2"} rounded-xl p-4`;
const labelClass = "text-[13.5px] leading-[20px] text-foreground";
const meta = "text-[12.5px] leading-[18px] text-muted-foreground";
const reasonClass = (props: CardProps) => `mt-1 whitespace-pre-wrap break-words text-[14px] ${props.inChat ? "leading-[26px]" : "leading-[21px]"} text-muted-foreground`;
const keepKeys = {
  once: "chat.secretRun.keepOnce",
  chat: "chat.secretRun.remember",
  project: "chat.secretRun.save",
  global: "chat.secretRun.saveGlobally",
} as const;
type Keep = keyof typeof keepKeys;
const keepChoices: Keep[] = ["once", "chat", "project", "global"];

const childID = (id: string | undefined, name: string) => id ? `${id}-${name}` : undefined;

function waitingNode(props: CardProps, asking: () => boolean) {
  const node = signal<ViewRef | null>(null);
  const partId = computed(() => props.part.id);
  const waits = computed(asking);
  effect(() => {
    const current = node();
    const id = partId();
    if (waits() && current) untracked(() => props.onPageWaiting?.(current, id));
  });
  return node.set;
}

function SecretInput(props: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  label: string;
  placeholder?: string;
  disabled: boolean;
  testID?: string;
}) {
  const revealed = signal(false);
  const actionLabel = () => t(revealed() ? "chat.secretRequest.hideSecret" : "chat.secretRequest.showSecret");
  return (
    <View class={`${FIELD_SURFACE} h-8 min-w-0 flex-1 flex-row items-center ps-2.5 pe-9`}>
      <FieldEdges radius={7} />
      <Input testID={childID(props.testID, "input")} value={props.value} onChange={({ value }) => props.onChange(value)}
        onSubmit={props.onSubmit} submitBehavior="submit" placeholder={props.placeholder ?? t("chat.secretRequest.placeholder")}
        accessibilityLabel={props.label} masked={!revealed()} disabled={props.disabled} readonly={props.disabled}
        autoComplete="off" autoCorrect={false} autoCapitalize="none"
        class="h-[1.3125rem] flex-1 bg-transparent text-[14px] text-foreground placeholder:text-muted-foreground" />
      <View class="absolute end-1 top-0.5" tooltip={rowTooltip(actionLabel())}>
        <Button testID={childID(props.testID, "reveal")} variant="ghost" size="icon" class="size-7 text-muted-foreground hover:text-foreground"
          accessibilityLabel={actionLabel()} pressed={revealed()} disabled={props.disabled} onPress={() => revealed.set(!revealed())}>
          <Icon name={revealed() ? "eye-off" : "eye"} class="size-4" />
        </Button>
      </View>
    </View>
  );
}

function SecretCallRow(props: { part: ToolPart }) {
  const expanded = signal(false);
  const isMobile = useUIStore((state) => state.isMobile);
  return <ToolPartRow part={props.part} isExpanded={expanded()} onToggle={() => expanded.set(!expanded())} isMobile={isMobile} animateTailText={false} />;
}

function RemoteNotice(props: { testID?: string }) {
  return <Text testID={props.testID} class={`${tile} p-4`}>{t("chat.secretRequest.onMachine")}</Text>;
}

function OfflineNotice() {
  return <Text class={meta}>{t("connection.unavailable.reconnectToSubmit")}</Text>;
}

export function SecretRequestCard(props: CardProps & { request: RequestedSecret }) {
  const value = signal("");
  const busy = signal(false);
  const sent = signal(false);
  const disabled = () => busy() || props.offline === true || !props.answerSecretRequest;
  const ref = waitingNode(props, () => !sent() && props.remote !== true);
  const send = async (answer: { value: string } | { declined: true }) => {
    if (disabled() || sent()) return;
    const submit = props.answerSecretRequest;
    if (!submit) return;
    busy.set(true);
    try {
      await submit({ sessionId: props.part.sessionID, callId: props.part.callID, ...answer }, props.directory);
      value.set("");
      sent.set(true);
    } catch (error) {
      toast.error(t("chat.secretRequest.saveFailed"), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      busy.set(false);
    }
  };
  const submit = () => {
    if (value().trim()) void send({ value: value() });
  };
  return () => {
    if (props.remote) return <RemoteNotice testID={props.testID} />;
    if (sent()) return <SecretCallRow part={props.part} />;
    return (
      <View ref={ref} testID={props.testID} class={cardClass(props)}>
        <Text class={`${labelClass} font-semibold`}>{props.request.label}</Text>
        <Text class={reasonClass(props)}>{props.request.reason}</Text>
        <View class="mt-3 flex-row items-center gap-2">
          <SecretInput testID={props.testID} value={value()} onChange={value.set} onSubmit={submit} disabled={busy()}
            placeholder={props.request.placeholder} label={t("chat.secretRequest.inputLabel")} />
          <Button testID={childID(props.testID, "submit")} label={t("chat.secretRequest.save")} disabled={disabled() || !value().trim()} onPress={submit} />
        </View>
        <View class="mt-2 flex-row items-center gap-1.5">
          <Icon name="shield-check" class="size-3.5 shrink-0 text-muted-foreground" />
          <Text class={`min-w-0 flex-1 ${meta}`}>{t("chat.secretRequest.privacy")}</Text>
          <Button testID={childID(props.testID, "decline")} variant="ghost" size="sm" disabled={disabled()}
            label={t("chat.secretRequest.decline")} onPress={() => void send({ declined: true })} />
        </View>
        {props.offline ? <OfflineNotice /> : null}
      </View>
    );
  };
}

function useCardFields(props: CardProps, waiting: () => boolean) {
  const card = signal<SecretRunFields | null>(null);
  const read = () => props.readSecretRunFields?.({ sessionId: props.part.sessionID, callId: props.part.callID }, props.directory);
  const refresh = async () => {
    const fields = await read()?.catch(() => null);
    if (fields && waiting()) card.set(fields);
  };
  const sessionId = computed(() => props.part.sessionID);
  const callId = computed(() => props.part.callID);
  const directoryOf = computed(() => props.directory);
  const reading = computed(() => waiting() && !props.remote);
  effect(() => {
    const load = untracked(() => props.readSecretRunFields);
    const target = { sessionId: sessionId(), callId: callId() };
    const directory = directoryOf();
    card.set(null);
    if (!reading() || !load) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const fields = await load(target, directory).catch(() => null);
      if (!live) return;
      if (fields) card.set(fields);
      else timer = setTimeout(() => void poll(), RETRY_MS);
    };
    void poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  });
  return { card, refresh };
}

function useRunAnswer(props: CardProps, sendingError: "chat.secretRun.sendFailed" | "chat.secretForget.failed") {
  const sent = signal(false);
  const busy = signal(false);
  const waiting = () => props.callWaiting === true && !sent();
  const { card, refresh } = useCardFields(props, waiting);
  const disabled = () => busy() || props.offline === true || !props.answerSecretRequest;
  const send = async (answer: Omit<RunAnswer, "sessionId" | "callId"> | { declined: true }) => {
    if (disabled() || !waiting() || props.remote) return;
    const submit = props.answerSecretRequest;
    if (!submit) return;
    busy.set(true);
    try {
      await submit({ sessionId: props.part.sessionID, callId: props.part.callID, ...answer }, props.directory);
      sent.set(true);
    } catch (error) {
      toast.error(t(sendingError), { description: error instanceof Error ? error.message : String(error) });
      await refresh();
    } finally {
      busy.set(false);
    }
  };
  return { busy, card, disabled, refresh, send, waiting };
}

export function SecretRunCard(props: CardProps & { run: RequestedSecretRun }) {
  const { busy, card, disabled, refresh, send, waiting } = useRunAnswer(props, "chat.secretRun.sendFailed");
  const values = signal<Record<string, string>>({});
  const keep = signal<Record<string, Keep>>({});
  const asking = () => {
    const fields = card();
    return waiting() && fields !== null && (fields.fields.length > 0 || fields.saved.length > 0);
  };
  const ref = waitingNode(props, asking);
  const asked = () => props.run.fields.filter(({ env }) => card()?.fields.includes(env) && !card()?.saved.includes(env));
  const complete = () => asking() && asked().every(({ env }) => values()[env]?.trim());
  const options = () => keepChoices.filter((choice) => (choice !== "project" || card()?.canSave) && (choice !== "global" || card()?.canSaveGlobally));
  const chosen = (choice: Keep) => options().includes(choice) ? asked().filter(({ env }) => keep()[env] === choice).map(({ env }) => env) : [];
  effect(() => {
    if (!waiting()) {
      values.set({});
      keep.set({});
    }
  });
  const submit = () => {
    if (!complete()) return;
    void send({
      values: Object.fromEntries(asked().map(({ env }) => [env, values()[env] ?? ""])),
      remember: chosen("chat"), save: chosen("project"), saveGlobally: chosen("global"), saved: card()?.saved ?? [],
    });
  };
  const forget = async (env: string) => {
    const remove = props.forgetSavedSecret;
    if (!remove || busy() || props.offline || !waiting() || props.remote) return;
    busy.set(true);
    try {
      const next = await remove({ sessionId: props.part.sessionID, callId: props.part.callID, env }, props.directory);
      if (waiting()) card.set(next);
    } catch (error) {
      toast.error(t("chat.secretRun.forgetFailed"), { description: error instanceof Error ? error.message : String(error) });
      await refresh();
    } finally {
      busy.set(false);
    }
  };

  const isSaved = (env: string) => card()?.saved.includes(env) === true;
  const shownFields = () => props.run.fields.filter(({ env }) => isSaved(env) || card()?.fields.includes(env));
  const reused = () => props.run.fields.filter(({ env }) => card()?.reused.includes(env)).map(({ label }) => label);
  const storing = () => chosen("project").length > 0 || chosen("global").length > 0;
  const shown = computed(() => {
    if (props.remote && waiting()) return "remote";
    if (asking()) return "form";
    return waiting() ? "loading" : "row";
  });

  return () => {
    const view = shown();
    if (view === "remote") return <RemoteNotice testID={props.testID} />;
    if (view === "loading") return null;
    if (view === "row") return <SecretCallRow part={props.part} />;
    return (
      <View ref={ref} testID={props.testID} class={cardClass(props)}>
        <Text class={`${labelClass} font-semibold`}>{t("chat.secretRun.title", { program: props.run.program })}</Text>
        <Text class={reasonClass(props)}>{props.run.reason}</Text>
        <Scroll class="mt-3 max-h-32 rounded-lg bg-foreground/6 dark:bg-foreground/5 px-2 py-1.5">
          <Text accessibilityLabel={t("chat.secretRun.commandLabel")} class={`whitespace-pre-wrap break-all font-mono text-[12px] ${props.inChat ? "leading-[26px]" : "leading-[18px]"} text-foreground`}>{props.run.command}</Text>
        </Scroll>
        <View class="mt-3 gap-3">
          <Each of={shownFields()} key={(field) => field.env}>
            {(entry) => {
            const env = untracked(entry).env;
            const id = childID(props.testID, env);
            return (
              <View class="gap-1.5">
                <View class="flex-row items-baseline justify-between gap-2">
                  <Text class={`min-w-0 ${labelClass}`}>{entry().label}</Text>
                  <Text class={`shrink-0 font-mono ${meta}`}>{env}</Text>
                </View>
                <If when={!isSaved(env)} else={
                  <View class="flex-row items-center gap-1.5">
                    <Icon name="lock" class="size-3.5 shrink-0 text-muted-foreground" />
                    <Text class={`min-w-0 flex-1 ${meta}`}>{t(card()?.savedGlobally.includes(env) ? "chat.secretRun.savedGlobally" : "chat.secretRun.savedForProject")}</Text>
                    <Button testID={childID(id, "forget")} label={t("chat.secretRun.forgetSaved")} variant="ghost" size="sm"
                      disabled={busy() || props.offline || !props.forgetSavedSecret} onPress={() => void forget(env)} />
                  </View>
                }>
                    <SecretInput testID={id} label={entry().label} placeholder={entry().placeholder} value={values()[env] ?? ""}
                      onChange={(value) => values.set({ ...values(), [env]: value })} onSubmit={submit} disabled={busy()} />
                    <Select testID={childID(id, "keep")} label={t("chat.secretRun.keepLabel")} triggerClass="h-7 w-fit self-start px-2 text-[12.5px] leading-[18px] text-muted-foreground"
                      disabled={busy()} value={keep()[env] ?? "once"} options={options().map((value) => ({ value, title: t(keepKeys[value]) }))}
                      onValueChange={(value) => {
                        const choice = options().find((option) => option === value);
                        if (choice) keep.set({ ...keep(), [env]: choice });
                      }} />
                </If>
              </View>
            );
            }}
          </Each>
          {reused().length > 0 ? <Text class={meta}>{t("chat.secretRun.reused", { labels: reused().join(", ") })}</Text> : null}
          <View class="flex-row items-center gap-1.5">
            <Icon name={storing() ? "error-warning" : "shield-check"} class={`size-3.5 shrink-0 ${storing() ? "text-status-warning" : "text-muted-foreground"}`} />
            <Text class={`min-w-0 flex-1 ${meta} ${storing() ? "text-status-warning" : ""}`}>{t(storing() ? "chat.secretRun.storedWarning" : "chat.secretRun.privacy")}</Text>
            {props.offline ? <OfflineNotice /> : null}
            <Button testID={childID(props.testID, "decline")} label={t("chat.secretRequest.decline")} variant="ghost" size="sm"
              disabled={disabled()} onPress={() => void send({ declined: true })} />
            <Button testID={childID(props.testID, "submit")} label={t("chat.secretRun.submit")} size="sm" disabled={disabled() || !complete()} onPress={submit} />
          </View>
        </View>
      </View>
    );
  };
}

export function SecretForgetCard(props: CardProps) {
  const { card, disabled, send, waiting } = useRunAnswer(props, "chat.secretForget.failed");
  const ref = waitingNode(props, () => waiting() && (card()?.saved.length ?? 0) > 0);
  return () => {
    if (props.remote && waiting()) return <RemoteNotice testID={props.testID} />;
    const fields = card();
    if (!waiting() || !fields?.saved.length) return waiting() ? null : <SecretCallRow part={props.part} />;
    return (
      <View ref={ref} testID={props.testID} class={cardClass(props)}>
        <Text class={`${labelClass} font-semibold`}>{t("chat.secretForget.title")}</Text>
        <Text class={reasonClass(props)}>{t("chat.secretForget.description")}</Text>
        <View class="mt-3 gap-1">
          {fields.saved.map((env) => (
            <View class="flex-row items-center gap-1.5">
              <Icon name="lock" class="size-3.5 shrink-0 text-muted-foreground" />
              <Text class="min-w-0 flex-1 break-all font-mono text-[12.5px] leading-[18px] text-foreground">{env}</Text>
              <Text class={`shrink-0 ${meta}`}>
                {t(fields.savedInBoth.includes(env) ? "chat.secretRun.savedInBoth" : fields.savedGlobally.includes(env) ? "chat.secretRun.savedGlobally" : "chat.secretRun.savedForProject")}
              </Text>
            </View>
          ))}
        </View>
        <View class="mt-3 flex-row items-center justify-end gap-1.5">
          {props.offline ? <OfflineNotice /> : null}
          <Button testID={childID(props.testID, "decline")} label={t("chat.secretForget.keep")} variant="ghost" size="sm" disabled={disabled()} onPress={() => void send({ declined: true })} />
          <Button testID={childID(props.testID, "submit")} label={t("chat.secretForget.confirm")} variant="destructive" size="sm" disabled={disabled()}
            onPress={() => void send({ values: {}, remember: [], save: [], saveGlobally: [], saved: fields.saved })} />
        </View>
      </View>
    );
  };
}
