import { batch, cleanup, signal, Text, View } from "nsh";
import type { InputRef } from "nsh";
import { Input } from "nsh/base";

import { modelDiscoveryErrorSchema, modelDiscoveryResponseSchema } from "@/components/sections/providers/discovered-model";
import type { DiscoveredModel } from "@/components/sections/providers/discovered-model";
import { runtimeFetch } from "@/lib/runtime-fetch";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FIELD_SURFACE, FieldEdges } from "./input/input";
import { SettingsSection } from "./settings-section";

export type MachineDiscoveryRequest = {
  directory: string;
  providerID: string;
  baseURL: string;
  apiKey: string;
  enrich: false;
  signal: AbortSignal;
};

type Model = Pick<DiscoveredModel, "id">;

export type MachineDiscoveryState =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "success"; models: readonly Model[] };

export type MachineProviderDiscoveryProps = {
  providerId: string;
  directory: string;
  discoverModels?: (request: MachineDiscoveryRequest) => Promise<readonly Model[]>;
  initialBaseURL?: string;
  initialDiscovery?: MachineDiscoveryState;
  testID?: string;
};

type DiscoveryFieldProps = {
  label: string;
  value: string;
  disabled: boolean;
  password?: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
  setRef?: (input: InputRef | undefined) => void;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-start";

async function discoverOnMachine({ directory, signal: abort, ...request }: MachineDiscoveryRequest): Promise<readonly Model[]> {
  const response = await runtimeFetch("/api/provider/discover-models/machine", {
    directory,
    method: "POST",
    signal: abort,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(modelDiscoveryErrorSchema.safeParse(result).data?.error ?? t("settings.providers.page.custom.discovery.failed"));
  }
  return modelDiscoveryResponseSchema.parse(result).models;
}

function DiscoveryField(props: DiscoveryFieldProps) {
  let input: InputRef | undefined;
  return (
    <View testID={props.testID && `${props.testID}-label`}>
      <View role="none" focusable={false} onPress={() => { if (!props.disabled) input?.focus(); }}>
        <Text class="text-base leading-6 text-start">{props.label}</Text>
      </View>
      <View class="group relative">
        <Input
          ref={(next) => {
            input = next ?? undefined;
            props.setRef?.(input);
          }}
          testID={props.testID}
          value={props.value}
          disabled={props.disabled}
          readonly={props.disabled}
          masked={props.password}
          keyboardType={props.password ? "default" : "url"}
          autoComplete="off"
          autoCorrect={false}
          autoCapitalize="none"
          submitBehavior="submit"
          role="textbox"
          accessibilityLabel={props.label}
          accessibilityState={{ disabled: props.disabled }}
          onChange={({ value }) => props.onChange(value)}
          onSubmit={() => props.onSubmit()}
          class={`${FIELD_SURFACE} focus:hover:bg-field-bg h-8 w-full min-w-0 px-2.5 text-[13.5px] text-foreground ${props.disabled ? "opacity-50 hover:bg-field-bg" : ""}`}
        />
        <View class={`pointer-events-none absolute inset-0 ${props.disabled ? "opacity-50" : ""}`}>
          <FieldEdges radius={7} />
        </View>
      </View>
    </View>
  );
}

export function MachineProviderDiscovery(props: MachineProviderDiscoveryProps) {
  const url = signal(props.initialBaseURL ?? "");
  const apiKey = signal("");
  const discovery = signal(props.initialDiscovery);
  const busy = () => discovery()?.status === "loading";
  const disabled = () => busy() || !url().trim();
  const id = (part: string) => props.testID && `${props.testID}-${part}`;
  let urlInput: InputRef | undefined;
  let request: AbortController | undefined;
  cleanup(() => request?.abort());

  async function discover() {
    if (request || disabled()) return;
    const baseURL = url().trim();
    try {
      new URL(baseURL);
    } catch {
      urlInput?.focus();
      return;
    }

    const controller = new AbortController();
    request = controller;
    discovery.set({ status: "loading" });
    const failed = () => t("settings.providers.page.custom.discovery.failed");
    try {
      const models = await (props.discoverModels ?? discoverOnMachine)({
        directory: props.directory,
        providerID: props.providerId,
        baseURL,
        apiKey: apiKey().trim(),
        enrich: false,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      batch(() => {
        discovery.set({ status: "success", models });
        apiKey.set("");
      });
    } catch (failure) {
      if (!controller.signal.aborted) discovery.set({ status: "error", error: failure instanceof Error ? failure.message : failed() });
    } finally {
      request = undefined;
    }
  }

  return (
    <SettingsSection testID={props.testID} title={t("settings.providers.page.custom.discovery.fetch")} settingsItem="providers.models">
      <View testID={id("form")} class="gap-2">
        <DiscoveryField
          testID={id("url")}
          label={t("settings.providers.page.custom.field.baseURL.label")}
          value={url()}
          disabled={busy()}
          setRef={(input) => { urlInput = input; }}
          onChange={(value) => batch(() => {
            url.set(value);
            discovery.set(undefined);
          })}
          onSubmit={() => void discover()}
        />
        <DiscoveryField
          testID={id("key")}
          label={t("settings.providers.page.custom.field.apiKey.label")}
          value={apiKey()}
          disabled={busy()}
          password
          onChange={apiKey.set}
          onSubmit={() => void discover()}
        />
        <Button
          testID={id("submit")}
          size="xs"
          variant="outline"
          class={`mt-0.5 self-start ${disabled() ? "" : "focus-visible:bg-btn-outline-bg-hover"}`}
          label={t(busy() ? "settings.providers.page.custom.discovery.fetching" : "settings.providers.page.custom.discovery.fetch")}
          disabled={disabled()}
          onPress={() => void discover()}
        />
      </View>
      {() => {
        const result = discovery();
        if (result?.status === "error" && result.error) {
          return (
            <Text testID={id("error")} role="alert" accessibilityLiveRegion="assertive" class={`${META} text-status-error`}>
              {result.error}
            </Text>
          );
        }
        if (result?.status !== "success") return null;
        if (result.models.length === 0) {
          return (
            <Text testID={id("empty")} class={META}>{t("settings.providers.page.models.none")}</Text>
          );
        }
        return (
          <View testID={id("models")} role="list" accessibilityLabel={t("settings.providers.page.custom.discovery.review")}>
            {result.models.map((model, index) => (
              <Text testID={id(`model-${index}`)} class={META}>{model.id}</Text>
            ))}
          </View>
        );
      }}
    </SettingsSection>
  );
}
