import { batch, Canvas, cleanup, signal, Text, token, View } from "nsh";
import type { InputRef } from "nsh";
import { Input } from "nsh/base";

import { z } from "zod";

import { runtimeFetch } from "@/lib/runtime-fetch";
import { generateUuid } from "@/lib/uuid";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { FieldEdges, FIELD_SURFACE } from "./input/input";
import { SettingsStackedField } from "./settings-section";

export type MachineProviderEndpointRequest = {
  directory: string;
  providerID: string;
  version: string;
  attempt: string;
  baseURL: string;
  key: string;
  copyID?: string;
};

export type MachineProviderEndpointResult = { ok: true } | { ok: false; code: string };

export type MachineProviderEndpointDraft = {
  url?: string;
  key?: string;
  copyId?: string;
  result?: string;
};

export type MachineProviderEndpointProps = {
  providerId: string;
  version: string;
  directory: string;
  onSaved: () => void;
  saveEndpoint?: (request: MachineProviderEndpointRequest, signal: AbortSignal) => Promise<MachineProviderEndpointResult>;
  defaultOpen?: boolean;
  defaultDraft?: MachineProviderEndpointDraft;
  saving?: boolean;
  testID?: string;
};

const refusal = z.object({ code: z.string() });

async function saveOnMachine({ directory, ...request }: MachineProviderEndpointRequest, abort: AbortSignal): Promise<MachineProviderEndpointResult> {
  const response = await runtimeFetch("/api/provider/edit-connection/machine", {
    directory,
    method: "POST",
    signal: abort,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  if (response.ok) return { ok: true };
  return { ok: false, code: refusal.safeParse(await response.json()).data?.code ?? "failed" };
}

function EndpointField(props: {
  testID?: string;
  label: string;
  kind?: "url" | "password";
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
  inputRef: (input: InputRef) => void;
}) {
  return (
    <View testID={props.testID ? `${props.testID}-field` : undefined}>
      <SettingsStackedField label={props.label}>
        <View testID={props.testID} class={`${FIELD_SURFACE} h-8 w-full min-w-0 flex-row items-center px-2.5 ${props.disabled ? "pointer-events-none opacity-50" : ""}`}>
          <FieldEdges radius={7} />
          <Input
            ref={props.inputRef}
            role="textbox"
            accessibilityLabel={props.label}
            accessibilityState={{ disabled: props.disabled }}
            value={props.value}
            onChange={({ value }) => props.onChange(value)}
            onSubmit={props.onSubmit}
            submitBehavior="submit"
            masked={props.kind === "password"}
            keyboardType={props.kind === "url" ? "url" : "default"}
            autoComplete={props.kind === "password" ? "new-password" : "off"}
            autoCorrect={false}
            autoCapitalize="none"
            disabled={props.disabled}
            readonly={props.disabled}
            class="h-[21px] flex-1 bg-transparent text-[13.5px] text-surface-elevated-foreground selection:bg-interactive-selection"
          />
        </View>
      </SettingsStackedField>
    </View>
  );
}

function validUrl(value: string) {
  if (!value) return false;
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

export function MachineProviderEndpoint(props: MachineProviderEndpointProps) {
  const open = signal(props.defaultOpen ?? false);
  const url = signal(props.defaultDraft?.url ?? "");
  const key = signal(props.defaultDraft?.key ?? "");
  const copyId = signal(props.defaultDraft?.copyId ?? "");
  const result = signal(props.defaultDraft?.result ?? "");
  const pending = signal(false);
  const attempt = generateUuid();
  const lifetime = new AbortController();
  cleanup(() => lifetime.abort());

  let urlInput: InputRef | undefined;
  let copyInput: InputRef | undefined;
  const busy = () => pending() || props.saving === true;
  const copying = () => result() === "conflict" || copyId() !== "";
  const disabled = () => busy() || !url() || !key() || copyId() === props.providerId;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const updateUrl = (value: string) => batch(() => {
    url.set(value.replace(/[\r\n]/g, "").replace(/^[\t\f ]+|[\t\f ]+$/g, ""));
    key.set("");
    result.set("");
    copyId.set("");
  });

  const submit = async () => {
    const { signal } = lifetime;
    if (!open() || disabled() || signal.aborted) return;
    if (!validUrl(url())) {
      urlInput?.focus();
      return;
    }
    if (copying() && !copyId()) {
      copyInput?.focus();
      return;
    }
    const { providerId } = props;
    pending.set(true);
    try {
      const response = await (props.saveEndpoint ?? saveOnMachine)({
        directory: props.directory,
        providerID: providerId,
        version: props.version,
        attempt,
        baseURL: url(),
        key: key(),
        copyID: copyId() || undefined,
      }, signal);
      if (signal.aborted) return;
      if (response.ok) {
        props.onSaved();
        return;
      }
      batch(() => {
        result.set(response.code);
        if (response.code === "conflict") copyId.set(`${providerId}-new`);
      });
    } catch {
      if (!signal.aborted) result.set("failed");
    } finally {
      if (!signal.aborted) pending.set(false);
    }
  };

  const summary = () => t("settings.providers.endpoint.replace");
  const alert = () => t(result() === "interrupted" ? "settings.providers.endpoint.interrupted"
    : result() === "disconnected" ? "settings.providers.page.custom.authFailure.keyAfterConfig"
      : "settings.providers.page.toast.customProviderSaveFailed");

  return (
    <View testID={props.testID} class="min-w-0 text-[16px] leading-[24px] text-foreground">
      <View
        testID={id("summary")}
        role="button"
        accessibilityLabel={summary()}
        accessibilityState={{ expanded: open() }}
        onPress={() => open.set(!open())}
        class={`flex-row items-start cursor-pointer ${FOCUS_FILL}`}
      >
        <Canvas
          class={`mt-1.5 size-3 shrink-0 me-1 ${open() ? "rotate-90" : "rtl:rotate-180"}`}
          accessibilityElementsHidden
          draw={(ctx) => {
            ctx.fillStyle = token("foreground");
            ctx.beginPath();
            ctx.moveTo(1, 0);
            ctx.lineTo(12, 6);
            ctx.lineTo(1, 12);
            ctx.closePath();
            ctx.fill();
          }}
        />
        <Text class="min-w-0">{summary()}</Text>
      </View>
      <If when={open()}>
        <View testID={id("form")} class="gap-3">
          <Text testID={id("warning")}>{t("settings.providers.endpoint.warning")}</Text>
          <EndpointField
            testID={id("url")}
            label={t("settings.providers.page.custom.field.baseURL.label")}
            kind="url"
            value={url()}
            disabled={busy()}
            inputRef={(input) => { urlInput = input; }}
            onChange={updateUrl}
            onSubmit={submit}
          />
          <EndpointField
            testID={id("key")}
            label={t("settings.providers.page.custom.field.apiKey.label")}
            kind="password"
            value={key()}
            disabled={busy()}
            inputRef={() => undefined}
            onChange={key.set}
            onSubmit={submit}
          />
          <If when={copying()}>
            <>
              <Text testID={id("conflict")}>{t("settings.providers.endpoint.conflict")}</Text>
              <EndpointField
                testID={id("copy-id")}
                label={t("settings.providers.page.custom.field.providerID.label")}
                value={copyId()}
                disabled={busy()}
                inputRef={(input) => { copyInput = input; }}
                onChange={copyId.set}
                onSubmit={submit}
              />
            </>
          </If>
          <If when={result() && result() !== "conflict"}>
            <Text testID={id("alert")} role="alert" accessibilityLiveRegion="assertive">{alert()}</Text>
          </If>
          <Button
            testID={id("submit")}
            class={`self-start ${FOCUS_FILL}`}
            size="sm"
            disabled={disabled()}
            onPress={submit}
            label={t(copyId() ? "settings.providers.endpoint.copy" : "settings.providers.endpoint.replace")}
          />
        </View>
      </If>
    </View>
  );
}
