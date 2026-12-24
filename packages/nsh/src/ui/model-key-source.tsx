import { Text, View } from "nsh";
import { Input as NativeInput } from "nsh/base";

import type { HostLoginOffer, KeySourceChoice, SpaceModelProviderOption } from "@/components/session/spaces/spaceModelKeys";

import { t } from "../lib/i18n";
import { FIELD_SURFACE, FieldEdges, Input } from "./input/input";
import { Select } from "./select";

export type ModelKeySourceProps = {
  provider: SpaceModelProviderOption;
  login: HostLoginOffer | null;
  choice: KeySourceChoice;
  onChange: (change: Partial<KeySourceChoice>) => void;
  machine?: string | null;
  keysLocked?: boolean;
  testID?: string;
};

type Source = KeySourceChoice["source"];
const META = "self-stretch text-start text-[12.5px] leading-[18px]";

export function ModelKeySource(props: ModelKeySourceProps) {
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const labelOf = (source: Source) => {
    if (source === "login" && props.login) return t("spaces.create.access.login", { name: props.login.name });
    if (source === "stored") return t("spaces.create.access.stored");
    return source === "typed" ? t("spaces.create.access.typed") : t("spaces.create.access.fromEnv");
  };
  const sources = (): Source[] => [
    ...(props.login ? ["login"] as const : []),
    ...(props.provider.storedKey ? ["stored"] as const : []),
    "env",
    "typed",
  ];
  const loginNoEnd = () => (
    props.login && props.login.expires === null && props.choice.source === "login"
      ? <Text testID={part("login-no-end")} class={`${META} text-status-warning`}>{t("spaces.create.access.loginNoEnd")}</Text>
      : null
  );

  return () => {
    const custom = props.provider.custom;
    if (custom) {
      return (
        <View testID={props.testID} class="gap-1">
          {custom.blocked === "unsupported" ? (
            <Text testID={part("custom-note")} class={`${META} text-status-warning`}>{t("spaces.create.access.customUnsupported")}</Text>
          ) : (
            <Text testID={part("custom-note")} class={`${META} text-muted-foreground`}>
              {t(custom.hasKey ? "spaces.create.access.customHostKey" : "spaces.create.access.customNoKey")}
            </Text>
          )}
          {custom.blocked === null && custom.loopback && props.machine ? (
            <Text testID={part("loopback")} class={`${META} text-status-warning`}>
              {t("spaces.create.access.customLoopbackOnMachine", { machine: props.machine })}
            </Text>
          ) : null}
        </View>
      );
    }
    if (!props.provider.key) {
      return props.login ? (
        <View testID={props.testID} class="gap-1">
          <Text testID={part("login-only")} class={`${META} text-muted-foreground`}>
            {t("spaces.create.access.loginOnly", { name: props.login.name })}
          </Text>
          {loginNoEnd()}
        </View>
      ) : null;
    }

    return (
      <View
        testID={props.testID}
        class={props.choice.source === "login" && !props.provider.storedLogin && props.login?.expires !== null
          ? "gap-1.5 mb-1.5"
          : "gap-1.5"}
      >
        <View class="items-start">
          <Select
            testID={part("select")}
            portalToBody
            options={sources().map((value) => ({ value, title: labelOf(value) }))}
            value={props.choice.source}
            onValueChange={(value) => {
              const source = sources().find((option) => option === value);
              if (source) props.onChange({ source });
            }}
            placeholder={labelOf(props.choice.source)}
            label={t("spaces.create.access.sourceAria", { provider: props.provider.name })}
            triggerClass="max-w-full text-foreground"
            popupClass="min-w-[128px]"
          />
        </View>
        {props.provider.storedLogin ? (
          <Text testID={part("stored-login")} class={`${META} text-muted-foreground`}>
            {t(props.keysLocked ? "spaces.create.access.storedIsLoginLocked" : "spaces.create.access.storedIsLogin", { name: props.provider.name })}
          </Text>
        ) : null}
        {props.choice.source === "env" ? (
          <Input
            testID={part("env")}
            value={props.choice.envName}
            onChange={(envName) => props.onChange({ envName })}
            inputClass="font-mono text-[13.5px] leading-[20px]"
            placeholder={t("spaces.create.access.envNamePlaceholder")}
            label={t("spaces.create.access.envNameAria", { provider: props.provider.name })}
          />
        ) : props.choice.source === "typed" ? (
          <View testID={part("key")} class={`${FIELD_SURFACE} h-8 w-full min-w-0 flex-row items-center px-2.5`}>
            <FieldEdges radius={7} />
            <NativeInput
              masked
              role="textbox"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              submitBehavior="submit"
              value={props.choice.value}
              onChange={({ value }) => props.onChange({ value })}
              accessibilityLabel={t("spaces.create.access.keyAria", { provider: props.provider.name })}
              class="h-5 flex-1 bg-transparent text-[13.5px] leading-[20px] text-foreground selection:bg-interactive-selection"
            />
          </View>
        ) : null}
        {props.choice.source !== "login" ? (
          <Text testID={part("source-note")} class={`${META} text-muted-foreground`}>
            {t(props.choice.source === "env" ? "spaces.create.access.envComesBack"
              : props.choice.source === "stored" ? "spaces.create.access.storedComesBack"
                : "spaces.create.access.typedNotKept")}
          </Text>
        ) : null}
        {loginNoEnd()}
      </View>
    );
  };
}
