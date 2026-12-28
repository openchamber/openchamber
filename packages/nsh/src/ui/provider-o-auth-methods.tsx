import { Clipboard, cleanup, computed, effect, signal, Text, untracked, View } from "nsh";

import type { FormField, FormValue } from "@/lib/opencode/model";
import { nodeIdOfLocation, remoteDirectoryHeaders } from "@/lib/locations/location";
import { getIntegrationClient } from "@/lib/opencode/integration-catalog";
import { normalizeOpencodeError, type OpencodeApiError } from "@/lib/opencode/client";
import { isAmbiguousTransportFailure } from "@/lib/relay/transport-error";
import { runtimeFetch } from "@/lib/runtime-fetch";
import * as providerOAuth from "@/components/sections/providers/provider-oauth";
import type { OAuthAttempt } from "@/components/sections/providers/provider-oauth";
import type { SignInMethod } from "@/components/sections/providers/providerAuth";
import { openUrl } from "../host/open-url";
import { t, translate, type I18nKey } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { textDirection } from "./composer-context-model";
import { Input } from "./input/input";
import { ProviderFormFields } from "./provider-form-fields";
import { Spinner } from "./spinner";
import { toast } from "./toast";

type IntegrationApi = ReturnType<typeof getIntegrationClient>["integration"];

export type ProviderOAuthIntegrationClient = {
  integration: {
    oauth: Pick<IntegrationApi["oauth"], "connect" | "status" | "complete" | "cancel">;
    connect: Pick<IntegrationApi["connect"], "external">;
  };
};

export type ProviderOAuthHelpers = Pick<
  typeof providerOAuth,
  | "collectFieldAnswer"
  | "defaultFieldValues"
  | "describeOAuthError"
  | "extractUserCode"
  | "fieldLabel"
  | "loopbackCallbackMode"
  | "firstUnansweredField"
  | "isAnswerableField"
  | "shouldOpenAuthorizationUrl"
  | "startMachineSignIn"
>;

export type ProviderOAuthMethodsProps = {
  integrationId: string;
  methods: SignInMethod[];
  onConnected: () => void | Promise<void>;
  directory?: string | null;
  label?: string;
  class?: string;
  autoStart?: boolean;
  showMethodLabels?: boolean;
  connectLabel?: string;
  showStartButton?: boolean;
  onActiveChange?: (active: boolean) => void;
  onCancel?: () => void;
  integrationClient?: ProviderOAuthIntegrationClient;
  oauth?: ProviderOAuthHelpers;
  isRemoteDirectory?: (directory: string | null | undefined) => boolean;
  submitMachineCallback?: (directory: string, integrationId: string, attemptID: string, code: string) => Promise<boolean>;
  isAmbiguousTransportFailure?: (error: OpencodeApiError) => boolean;
  testID?: string;
};

type OAuthConnectInput = Parameters<IntegrationApi["oauth"]["connect"]>[0] & { answer?: Record<string, FormValue> };

type Flow =
  | { phase: "idle" }
  | { phase: "prompting"; methodID: string; fields: FormField[]; error: string | null }
  | { phase: "connecting"; methodID: string }
  | { phase: "waiting"; methodID: string; attempt: OAuthAttempt }
  | { phase: "awaitingCode"; methodID: string; attempt: OAuthAttempt; submitting: boolean }
  | { phase: "failed"; methodID: string; message: string };

const IDLE: Flow = { phase: "idle" };

const STATUS_POLL_INTERVAL_MS = 1500;
const MAX_STATUS_POLL_RETRY_INTERVAL_MS = 12000;

const META_CLASS = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const oauthTranslator: providerOAuth.ProviderOAuthTranslator = (key, params) => translate(key, params ?? undefined);

async function submitCallbackToMachine(directory: string, integrationId: string, attemptID: string, code: string): Promise<boolean> {
  const response = await runtimeFetch(`/api/integration/${encodeURIComponent(integrationId)}/connect/oauth/${encodeURIComponent(attemptID)}/callback`, {
    method: "POST",
    headers: { ...remoteDirectoryHeaders(directory), "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  return response.ok;
}

type AttemptOwner = { client: ProviderOAuthIntegrationClient; integrationID: string; directory: string | null | undefined; remote: boolean };

export function ProviderOAuthMethods(props: ProviderOAuthMethodsProps) {
  const flow = signal<Flow>(IDLE);
  const fieldValues = signal<Record<string, FormValue>>({});
  const codeInput = signal("");
  const redirectInput = signal("");
  const redirectSubmit = signal<{ submitting: boolean; error: string | null }>({ submitting: false, error: null });
  let activeAttempt: string | null = null;
  let owner: AttemptOwner | null = null;
  let unmounted = false;
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const client = (): ProviderOAuthIntegrationClient => props.integrationClient ?? getIntegrationClient(props.directory);
  const helpers = (): ProviderOAuthHelpers => props.oauth ?? providerOAuth;
  const isRemote = () => props.isRemoteDirectory?.(props.directory) ?? Boolean(nodeIdOfLocation(props.directory));

  const describe = (error: Error | OpencodeApiError | { name?: string; message?: string }, fallbackKey: I18nKey): string =>
    helpers().describeOAuthError(error, oauthTranslator, fallbackKey);

  const cancelAttempt = (attemptID: string) => {
    activeAttempt = null;
    const started = owner;
    if (started) void started.client.integration.oauth.cancel({ integrationID: started.integrationID, attemptID }).catch(() => undefined);
  };

  cleanup(() => {
    unmounted = true;
    const pending = activeAttempt;
    if (pending) cancelAttempt(pending);
  });

  const activeMethodID = () => {
    const current = flow();
    return current.phase === "idle" ? null : current.methodID;
  };
  const signInActive = computed(() => flow().phase !== "idle" && flow().phase !== "failed");

  effect(() => {
    const onActiveChange = props.onActiveChange;
    if (!signInActive() || !onActiveChange) return;
    untracked(() => onActiveChange(true));
    return () => onActiveChange(false);
  });

  const busy = () => {
    const current = flow();
    return current.phase === "connecting" || current.phase === "waiting" || (current.phase === "awaitingCode" && current.submitting);
  };

  const copy = async (value: string, successKey: I18nKey, failureKey: I18nKey) => {
    const result = await Clipboard.writeText(value).catch(() => "failed" as const);
    if (result !== "failed") {
      toast.success(translate(successKey));
      return;
    }
    toast.error(translate(failureKey));
  };

  const succeed = async (successKey: I18nKey = "settings.providers.page.toast.oauthCompleted") => {
    activeAttempt = null;
    flow.set(IDLE);
    toast.success(translate(successKey));
    await props.onConnected();
  };

  const fail = (methodID: string, error: Error | OpencodeApiError, fallbackKey: I18nKey) => {
    activeAttempt = null;
    flow.set({ phase: "failed", methodID, message: describe(error, fallbackKey) });
  };

  const pollAttempt = async (methodID: string, attempt: OAuthAttempt, started: AttemptOwner) => {
    const { attemptID, paste } = attempt;
    let pollInterval = STATUS_POLL_INTERVAL_MS;
    while (activeAttempt === attemptID) {
      await wait(pollInterval);
      if (activeAttempt !== attemptID) return;
      try {
        const { data: status } = await started.client.integration.oauth.status({ integrationID: started.integrationID, attemptID });
        if (activeAttempt !== attemptID) return;
        pollInterval = STATUS_POLL_INTERVAL_MS;
        if (status.status === "complete") {
          await succeed();
          return;
        }
        if (status.status === "failed") {
          flow.set({ phase: "failed", methodID, message: status.message });
          activeAttempt = null;
          return;
        }
      } catch (error) {
        if (activeAttempt !== attemptID) return;
        if (paste && (props.isAmbiguousTransportFailure ?? isAmbiguousTransportFailure)(normalizeOpencodeError("integration.oauth.status", error))) {
          pollInterval = Math.min(pollInterval * 2, MAX_STATUS_POLL_RETRY_INTERVAL_MS);
          continue;
        }
        fail(methodID, error instanceof Error ? error : new Error(String(error)), "settings.providers.page.toast.oauthCompleteFailed");
        return;
      }
    }
  };

  const runExternalConnect = async (methodID: string, answer: Record<string, FormValue>) => {
    flow.set({ phase: "connecting", methodID });
    try {
      await client().integration.connect.external({
        integrationID: props.integrationId,
        methodID,
        answer: Object.keys(answer).length > 0 ? answer : undefined,
      });
    } catch (error) {
      fail(methodID, error instanceof Error ? error : new Error(String(error)), "settings.providers.page.toast.externalConnectFailed");
      return;
    }
    await succeed("settings.providers.page.toast.externalConnected");
  };

  const connectInput = (methodID: string, answer: Record<string, FormValue>) => {
    const input: OAuthConnectInput = {
      integrationID: props.integrationId,
      methodID,
      label: props.label || undefined,
    };
    if (Object.keys(answer).length > 0) input.answer = answer;
    return input;
  };

  const runConnect = async (method: SignInMethod, answer: Record<string, FormValue>) => {
    if (method.type === "external") {
      await runExternalConnect(method.id, answer);
      return;
    }
    flow.set({ phase: "connecting", methodID: method.id });
    const started: AttemptOwner = { client: client(), integrationID: props.integrationId, directory: props.directory, remote: isRemote() };
    owner = started;

    let attempt: OAuthAttempt;
    try {
      const response = started.directory && started.remote
        ? await helpers().startMachineSignIn(started.directory, started.integrationID, method.id, answer)
        : await started.client.integration.oauth.connect(connectInput(method.id, answer));
      const data = response.data;
      attempt = {
        attemptID: data.attemptID,
        mode: data.mode,
        url: data.url,
        instructions: data.instructions,
        paste: data.paste === true,
        machineCallback: "machineCallback" in data && data.machineCallback === true,
        machineOnly: started.remote && helpers().loopbackCallbackMode(data.url) === "fragment",
      };
    } catch (error) {
      fail(method.id, error instanceof Error ? error : new Error(String(error)), "settings.providers.page.toast.oauthStartFailed");
      return;
    }

    if (unmounted) {
      cancelAttempt(attempt.attemptID);
      return;
    }
    activeAttempt = attempt.attemptID;

    if (!attempt.machineOnly && helpers().shouldOpenAuthorizationUrl(started.integrationID, attempt.url)) void openUrl(attempt.url);

    if (attempt.mode === "code") {
      codeInput.set("");
      flow.set({ phase: "awaitingCode", methodID: method.id, attempt, submitting: false });
      return;
    }

    redirectInput.set("");
    redirectSubmit.set({ submitting: false, error: null });
    flow.set({ phase: "waiting", methodID: method.id, attempt });
    await pollAttempt(method.id, attempt, started);
  };

  const beginConnect = (method: SignInMethod) => {
    const fields = (method.form ?? []).filter(helpers().isAnswerableField);
    if (fields.length === 0) {
      void runConnect(method, {});
      return;
    }
    fieldValues.set(helpers().defaultFieldValues(fields));
    flow.set({ phase: "prompting", methodID: method.id, fields, error: null });
  };

  let autoStarted = false;
  effect(() => {
    const methods = props.methods;
    if (!props.autoStart || autoStarted || methods.length !== 1) return;
    autoStarted = true;
    untracked(() => beginConnect(methods[0]));
  });

  const submitFields = (method: SignInMethod) => {
    const current = flow();
    if (current.phase !== "prompting") return;
    const unanswered = helpers().firstUnansweredField(current.fields, fieldValues());
    if (unanswered) {
      flow.set({ ...current, error: t("settings.providers.page.auth.oauth.promptRequired", { field: helpers().fieldLabel(unanswered) }) });
      return;
    }
    void runConnect(method, helpers().collectFieldAnswer(current.fields, fieldValues()));
  };

  const submitCode = async () => {
    const current = flow();
    const started = owner;
    if (current.phase !== "awaitingCode" || !started) return;
    const code = codeInput().trim();
    if (!code) return;
    const { methodID, attempt } = current;
    codeInput.set("");
    flow.set({ ...current, submitting: true });
    try {
      await started.client.integration.oauth.complete({ integrationID: started.integrationID, attemptID: attempt.attemptID, code });
      await succeed();
    } catch {
      activeAttempt = null;
      flow.set({ phase: "failed", methodID, message: t("settings.providers.page.toast.oauthCompleteFailed") });
    }
  };

  const submitRedirect = async () => {
    const current = flow();
    const started = owner;
    if (current.phase !== "waiting" || !started) return;
    const address = redirectInput().trim();
    if (!address) return;
    const { attemptID } = current.attempt;
    redirectInput.set("");
    if (started.remote && URL.parse(address)?.hash) {
      flow.set({ ...current, attempt: { ...current.attempt, machineOnly: true } });
      return;
    }
    redirectSubmit.set({ submitting: true, error: null });
    try {
      if (started.directory && current.attempt.machineCallback) {
        const accepted = await (props.submitMachineCallback ?? submitCallbackToMachine)(started.directory, started.integrationID, attemptID, address);
        if (!accepted) throw new Error("Callback refused");
      } else {
        await started.client.integration.oauth.complete({ integrationID: started.integrationID, attemptID, code: address });
      }
    } catch {
      if (activeAttempt !== attemptID) return;
      redirectSubmit.set({ submitting: false, error: t("settings.providers.page.toast.oauthCompleteFailed") });
    }
  };

  const cancel = () => {
    codeInput.set("");
    redirectInput.set("");
    const current = flow();
    if (current.phase === "waiting" || current.phase === "awaitingCode") cancelAttempt(current.attempt.attemptID);
    flow.set(IDLE);
    props.onCancel?.();
  };

  const attemptDetails = (attempt: () => OAuthAttempt, prefix: string) => {
    const userCode = () => helpers().extractUserCode(attempt().instructions);
    return (
      <>
        <If when={attempt().instructions}>
          <Text testID={id(`${prefix}-instructions`)} class={`${META_CLASS} text-status-info-text bg-status-info-background px-2 py-1.5 rounded`}>
            {attempt().instructions}
          </Text>
        </If>
        <If when={userCode()}>
          {(code) => (
            <View testID={id(`${prefix}-device-code`)} class="flex flex-row items-center gap-2">
              <Input
                testID={id(`${prefix}-device-code-input`)}
                value={code()}
                readOnly
                label={t("settings.providers.page.auth.oauth.deviceCodeLabel")}
                class="flex-1"
                inputClass="font-mono text-center tracking-widest"
              />
              <Button
                testID={id(`${prefix}-copy-code`)}
                variant="outline"
                size="xs"
                class="font-normal shrink-0"
                onPress={() => void copy(code(), "settings.providers.page.toast.deviceCodeCopied", "settings.providers.page.toast.deviceCodeCopyFailed")}
                label={t("settings.providers.page.actions.copyCode")}
              />
            </View>
          )}
        </If>
        <If when={attempt().url}>
          <View testID={id(`${prefix}-link`)} class="flex flex-row items-center gap-2">
            <Input
              testID={id(`${prefix}-link-input`)}
              value={attempt().url}
              readOnly
              label={t("settings.providers.page.auth.oauth.linkLabel")}
              class="flex-1"
              inputClass="text-[12px] text-muted-foreground"
            />
            <View class="flex flex-row gap-1 shrink-0">
              <If when={!attempt().machineOnly}>
                <Button
                  testID={id(`${prefix}-open`)}
                  variant="outline"
                  size="xs"
                  class="font-normal"
                  onPress={() => void openUrl(attempt().url)}
                  label={t("settings.providers.page.actions.open")}
                />
              </If>
              <Button
                testID={id(`${prefix}-copy-link`)}
                variant="outline"
                size="xs"
                class="font-normal"
                onPress={() => void copy(attempt().url, "settings.providers.page.toast.oauthLinkCopied", "settings.providers.page.toast.oauthLinkCopyFailed")}
                label={t("settings.providers.page.actions.copy")}
              />
            </View>
          </View>
        </If>
      </>
    );
  };

  const renderMethod = (method: () => SignInMethod) => {
    const isActive = () => activeMethodID() === method().id;
    const methodID = (part: string) => id(`${method().id}-${part}`);
    const prompting = () => {
      const current = flow();
      return isActive() && current.phase === "prompting" ? current : null;
    };
    const connecting = () => {
      const current = flow();
      return isActive() && current.phase === "connecting" ? current : null;
    };
    const waiting = () => {
      const current = flow();
      return isActive() && current.phase === "waiting" ? current : null;
    };
    const awaitingCode = () => {
      const current = flow();
      return isActive() && current.phase === "awaitingCode" ? current : null;
    };
    const failed = () => {
      const current = flow();
      return isActive() && current.phase === "failed" ? current : null;
    };

    return (
      <View testID={id(method().id)} class="gap-3">
        <If when={props.showStartButton ?? true}>
          <View class="flex flex-row items-center justify-between gap-2">
            <If when={props.showMethodLabels ?? true}>
              <Text testID={methodID("label")} class="min-w-0 shrink text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{method().label}</Text>
            </If>
            <Button
              testID={methodID("connect")}
              variant="outline"
              size="xs"
              class="font-normal shrink-0"
              onPress={() => beginConnect(method())}
              disabled={busy()}
              label={props.connectLabel ?? t("settings.providers.page.actions.connect")}
            />
          </View>
        </If>

        <If when={prompting()}>
          {(prompting) => (
            <View testID={methodID("prompting")} class="gap-3">
              <ProviderFormFields
                testID={methodID("field")}
                fields={prompting().fields}
                values={fieldValues()}
                onChange={(key: string, value: FormValue) => fieldValues.set({ ...fieldValues(), [key]: value })}
              />
              <If when={prompting().error}>
                <Text testID={methodID("prompt-error")} class={`${META_CLASS} text-status-error`} style={{ direction: textDirection(prompting().error ?? "") }}>{prompting().error ?? ""}</Text>
              </If>
              <View class="flex flex-row items-center gap-2">
                <Button testID={methodID("continue")} size="xs" class="font-normal" onPress={() => submitFields(method())} label={t("settings.providers.page.actions.continue")} />
                <Button testID={methodID("cancel")} variant="ghost" size="xs" class="font-normal" onPress={cancel} label={t("settings.providers.page.actions.cancel")} />
              </View>
            </View>
          )}
        </If>

        <If when={connecting()}>
          <View testID={methodID("connecting")} class={`${META_CLASS} text-muted-foreground flex flex-row items-center gap-2`}>
            <Spinner class="h-3.5 w-3.5" />
            <Text>
              {method().type === "external"
                ? t("settings.providers.page.auth.external.connecting")
                : t("settings.providers.page.auth.oauth.starting")}
            </Text>
          </View>
        </If>

        <If when={waiting()}>
          {(waiting) => (
            <View testID={methodID("waiting")} class="gap-3">
              {attemptDetails(() => waiting().attempt, `${method().id}-waiting`)}
              <View class="flex flex-row items-center justify-between gap-2">
                <View class={`${META_CLASS} text-muted-foreground flex flex-row items-center gap-2`}>
                  <Spinner class="h-3.5 w-3.5" />
                  <Text testID={methodID("waiting-text")}>{t("settings.providers.page.auth.oauth.waiting")}</Text>
                </View>
                <Button testID={methodID("waiting-cancel")} variant="ghost" size="xs" class="font-normal shrink-0" onPress={cancel} label={t("settings.providers.page.actions.cancel")} />
              </View>
              <Text testID={methodID("waiting-hint")} class={`${META_CLASS} text-muted-foreground`}>
                {waiting().attempt.machineOnly ? t("settings.providers.page.auth.oauth.onMachine") : t("settings.providers.page.auth.oauth.waitingHint")}
              </Text>
              <If when={waiting().attempt.paste && !waiting().attempt.machineOnly}>
                <View testID={methodID("paste")} class="gap-2">
                  <Text class={`${META_CLASS} text-muted-foreground`}>{t("settings.providers.page.auth.oauth.pasteRedirectHint")}</Text>
                  <View class="flex flex-row items-center gap-2">
                    <Input
                      testID={methodID("redirect-input")}
                      value={redirectInput()}
                      onChange={(value) => redirectInput.set(value)}
                      onSubmit={() => void submitRedirect()}
                      placeholder={t("settings.providers.page.auth.oauth.pasteRedirectPlaceholder")}
                      label={t("settings.providers.page.auth.oauth.pasteRedirectPlaceholder")}
                      class="flex-1"
                      inputClass="font-mono text-[12px]"
                      disabled={redirectSubmit().submitting}
                    />
                    <Button
                      testID={methodID("redirect-complete")}
                      size="xs"
                      class="font-normal shrink-0"
                      onPress={() => void submitRedirect()}
                      disabled={redirectSubmit().submitting || redirectInput().trim().length === 0}
                      label={t("settings.providers.page.actions.complete")}
                    />
                  </View>
                  <Text testID={methodID("redirect-error")} class={`${META_CLASS} min-h-[1.125rem] text-status-error`}>{redirectSubmit().error ?? ""}</Text>
                </View>
              </If>
            </View>
          )}
        </If>

        <If when={awaitingCode()}>
          {(awaiting) => (
            <View testID={methodID("awaiting-code")} class="gap-3">
              {attemptDetails(() => awaiting().attempt, `${method().id}-code`)}
              <Text testID={methodID("code-hint")} class={`${META_CLASS} text-muted-foreground`}>{t("settings.providers.page.auth.oauth.codeHint")}</Text>
              <View class="flex flex-row items-center gap-2">
                <Input
                  testID={methodID("code-input")}
                  value={codeInput()}
                  onChange={(value) => codeInput.set(value)}
                  placeholder={t("settings.providers.page.auth.pasteAuthorizationCodePlaceholder")}
                  class="flex-1"
                  inputClass="font-mono text-[12px]"
                  disabled={awaiting().submitting}
                />
                <Button
                  testID={methodID("code-complete")}
                  size="xs"
                  class="font-normal shrink-0"
                  onPress={() => void submitCode()}
                  disabled={awaiting().submitting || codeInput().trim().length === 0}
                  label={awaiting().submitting ? t("settings.providers.page.actions.saving") : t("settings.providers.page.actions.complete")}
                />
                <Button
                  testID={methodID("code-cancel")}
                  variant="ghost"
                  size="xs"
                  class="font-normal shrink-0"
                  onPress={cancel}
                  disabled={awaiting().submitting}
                  label={t("settings.providers.page.actions.cancel")}
                />
              </View>
            </View>
          )}
        </If>

        <If when={failed()}>
          {(failed) => (
            <View testID={methodID("failed")} class="gap-2">
              <Text testID={methodID("failed-message")} class={`${META_CLASS} text-status-error`} style={{ direction: textDirection(failed().message) }}>{failed().message}</Text>
              <If when={(props.showStartButton ?? true) || props.onCancel}>
                <View class="flex flex-row items-center gap-2">
                  <Button
                    testID={methodID("try-again")}
                    variant="outline"
                    size="xs"
                    class="font-normal"
                    onPress={() => beginConnect(method())}
                    label={t("settings.providers.page.actions.tryAgain")}
                  />
                  <If when={props.onCancel}>
                    <Button testID={methodID("failed-cancel")} variant="ghost" size="xs" class="font-normal" onPress={cancel} label={t("settings.providers.page.actions.cancel")} />
                  </If>
                </View>
              </If>
            </View>
          )}
        </If>
      </View>
    );
  };

  return (
    <View testID={props.testID} class={cx("gap-4", props.class)}>
      <Each of={props.methods} key={(method) => method.id}>
        {(method) => renderMethod(method)}
      </Each>
    </View>
  );
}
