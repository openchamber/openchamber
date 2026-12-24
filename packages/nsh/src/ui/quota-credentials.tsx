import { batch, effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { InputRef } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FIELD_SURFACE, FieldEdges } from "./input/input";
import { toast } from "./toast";

type ProviderId = "exe-dev" | "cursor" | "zenmux";
type Status = { configured: boolean; secretMasked?: string };
type CredentialReply = Partial<Status> & { error?: string; valid?: boolean };
type FieldName = "usageToken" | "accessToken" | "refreshToken" | "platformApiKey";
type Values = Partial<Record<FieldName, string>>;
export type QuotaCredentialsRequest = (
  path: string,
  init?: { method: "PUT" | "POST" | "DELETE"; headers?: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; json: () => Promise<CredentialReply | null> }>;

export type QuotaCredentialsProps = {
  providerId: ProviderId;
  providerName: string;
  runtimeFetch?: QuotaCredentialsRequest;
  testID?: string;
};

const EXE_DEV_TOKEN_COMMAND = `ssh exe.dev "ssh-key generate-api-key --label=openchamber --exp=30d --cmds='billing credits usage'"`;
const FOCUS_FILL = "focus-visible:bg-linear-to-b focus-visible:from-interactive-hover focus-visible:to-interactive-hover";
const FIELDS = {
  "exe-dev": ["usageToken"],
  cursor: ["accessToken", "refreshToken"],
  zenmux: ["platformApiKey"],
} satisfies Record<ProviderId, FieldName[]>;

function readStatus(payload: CredentialReply | null): Status | null {
  return payload?.configured === undefined ? null : { configured: payload.configured, secretMasked: payload.secretMasked };
}

function CredentialField(props: {
  id?: string;
  name: FieldName;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  let input: InputRef | undefined;
  const label = () => t(`settings.providers.page.quotaCredentials.${props.name}`);
  return (
    <View testID={props.id && `${props.id}-label`} class="gap-1">
      <View focusable={false} role="none" onPress={() => input?.focus()}>
        <Text class="text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{label()}</Text>
      </View>
      <View class="group relative">
        <Input
          ref={(ref) => { input = ref; }}
          testID={props.id}
          role="textbox"
          accessibilityLabel={label()}
          value={props.value}
          placeholder={props.placeholder}
          masked
          submitBehavior="submit"
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect={false}
          onChange={({ value }) => props.onChange(value)}
          class={`${FIELD_SURFACE} h-7 w-full min-w-0 px-2.5 py-1 text-start font-mono text-xs leading-[16px] max-[1025px]:pointer-coarse:h-9 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] placeholder:text-muted-foreground focus:hover:bg-field-bg`}
        />
        <FieldEdges radius={7} />
      </View>
    </View>
  );
}

export function QuotaCredentials(props: QuotaCredentialsProps) {
  const status = signal<Status | null>(null);
  const values = signal<Values>({});
  const busy = signal(false);
  const route = () => `/api/quota/credentials/${props.providerId}`;
  const id = (part: string) => props.testID && `${props.testID}-${part}`;
  let savedCount = 0;

  effect(() => {
    const path = route();
    const fetchStatus = props.runtimeFetch;
    const savedBefore = savedCount;
    let current = true;
    batch(() => {
      status.set(null);
      values.set({});
    });
    if (fetchStatus) {
      void (async () => {
        try {
          const response = await fetchStatus(path);
          if (!response.ok) return;
          const next = readStatus(await response.json());
          if (current && savedCount === savedBefore) status.set(next);
        } catch {
          if (current && savedCount === savedBefore) status.set(null);
        }
      })();
    }
    return () => { current = false; };
  });

  const request = async (action: "save" | "validate" | "import" | "delete") => {
    if (busy()) return;
    const shownRoute = route();
    const savedMessage = t("settings.providers.page.quotaCredentials.saved", { provider: props.providerName });
    const saveFailed = t("settings.providers.page.openCodeGo.saveFailed");
    const submitted = values();
    const method = action === "save" ? "PUT" : action === "delete" ? "DELETE" : "POST";
    const path = method === "POST" ? `${shownRoute}/${action}` : shownRoute;
    busy.set(true);
    try {
      const response = await props.runtimeFetch?.(path, action === "save"
        ? { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(submitted) }
        : { method });
      if (!response) throw new Error();
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error);
      savedCount += 1;
      if (route() === shownRoute) {
        const next = readStatus(payload);
        if (next) status.set(next);
        if (values() === submitted) values.set({});
      }
      toast.success(savedMessage);
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : saveFailed);
    } finally {
      busy.set(false);
    }
  };

  return (
    <View testID={props.testID} class="mb-8">
      <View class="mb-1 px-1">
        <Text testID={id("title")} role="header" accessibilityLevel={3} class="text-start text-[14px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-foreground">{props.providerName}</Text>
      </View>
      <View class="gap-3 px-2 pb-2">
        {props.providerId === "exe-dev" && (
          <View class="gap-1.5">
            <Text testID={id("instructions")} class="text-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.providers.page.quotaCredentials.exeDevTokenInstructions")}</Text>
            <View testID={id("command")} class="rounded-[4px] bg-muted/50 px-2 py-1.5">
              <Text class="select-text break-all whitespace-pre-wrap text-start font-mono text-xs leading-[16px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[18.6667px] text-foreground">{EXE_DEV_TOKEN_COMMAND}</Text>
            </View>
          </View>
        )}
        {props.providerId === "zenmux" && (
          <Text testID={id("instructions")} class="text-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.providers.page.quotaCredentials.zenmuxInstructions")}</Text>
        )}
        {FIELDS[props.providerId].map((name) => (
          <CredentialField
            id={id(name)}
            name={name}
            placeholder={status()?.secretMasked ?? t("settings.providers.page.quotaCredentials.tokenPlaceholder")}
            value={values()[name] ?? ""}
            onChange={(value) => values.set({ ...values(), [name]: value })}
          />
        ))}
        <View class="flex-row flex-wrap gap-2">
          <Button testID={id("save")} class={FOCUS_FILL} size="xs" disabled={busy()} onPress={() => void request("save")} label={status()?.configured ? t("settings.providers.page.openCodeGo.replace") : t("settings.providers.page.openCodeGo.save")} />
          {status()?.configured && <Button testID={id("validate")} class="focus-visible:bg-btn-outline-bg-hover" variant="outline" size="xs" disabled={busy()} onPress={() => void request("validate")} label={t("settings.providers.page.openCodeGo.validate")} />}
          {props.providerId === "cursor" && <Button testID={id("import")} class="focus-visible:bg-btn-outline-bg-hover" variant="outline" size="xs" disabled={busy()} onPress={() => void request("import")} label={t("settings.providers.page.actions.connect")} />}
          {status()?.configured && <Button testID={id("delete")} class={FOCUS_FILL} variant="destructive" size="xs" disabled={busy()} onPress={() => void request("delete")} label={t("settings.providers.page.openCodeGo.delete")} />}
        </View>
      </View>
    </View>
  );
}
