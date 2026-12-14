import { computed, Text, View } from "nsh";

import type { RecoveryVariant } from "@/components/onboarding/desktopRecoveryConfig";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import type { IconName } from "./icon";

export type { RecoveryVariant } from "@/components/onboarding/desktopRecoveryConfig";

export type ServerUpdateState =
  | { kind: "idle" }
  | { kind: "updating" }
  | { kind: "refused"; error: string | null }
  | { kind: "auth" }
  | { kind: "timeout" };

export type DesktopConnectionRecoveryProps = {
  variant: RecoveryVariant;
  hostLabel?: string;
  hostUrl?: string;
  onRetry?: () => void;
  onUseLocal?: () => void;
  onUseRemote?: () => void;
  isRetrying?: boolean;
  onUpdateServer?: () => void;
  serverUpdate?: ServerUpdateState;
  descriptionHost?: string;
  redactedHostUrl?: string;
  testID?: string;
};

const COPY = {
  "local-unavailable": "localUnavailable",
  "remote-unreachable": "remoteUnreachable",
  "remote-incompatible": "remoteIncompatible",
  "remote-wrong-service": "incompatibleServer",
  "remote-missing": "noDefaultConnection",
  "missing-default-host": "noDefaultConnection",
} as const satisfies Record<RecoveryVariant, string>;

const FAILURE_COPY = {
  refused: "onboarding.desktopRecovery.remoteIncompatible.updateRefused",
  auth: "onboarding.desktopRecovery.remoteIncompatible.updateAuth",
  timeout: "onboarding.desktopRecovery.remoteIncompatible.updateTimeout",
} as const;

const UPDATE_IDLE: ServerUpdateState = { kind: "idle" };
const MANUAL_SERVER_UPDATE_COMMAND = "openchamber update";
const META = "text-[12.5px] leading-[18px]";

function ServerUpdateFailure(props: { state: ServerUpdateState; testID?: string }) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return () => {
    const state = props.state;
    if (state.kind === "idle" || state.kind === "updating") return null;
    return (
      <View class="gap-2">
        <Text testID={props.testID} class={`${META} text-status-error`}>{t(FAILURE_COPY[state.kind])}</Text>
        {state.kind === "refused" && state.error
          ? <Text testID={id("detail")} class={`${META} text-muted-foreground`}>{state.error}</Text>
          : null}
        <Text testID={id("instructions")} class={`${META} text-muted-foreground`}>
          {t("onboarding.desktopRecovery.remoteIncompatible.manualUpdate")}
        </Text>
        <View testID={id("command")} selectable class="rounded-[7px] border border-border bg-background/50 px-3 py-2">
          <Text class="font-mono text-[14px] leading-[20px] text-foreground">{MANUAL_SERVER_UPDATE_COMMAND}</Text>
        </View>
      </View>
    );
  };
}

function RecoveryAction(props: {
  testID?: string;
  label: string;
  icon: IconName;
  spinning?: boolean;
  disabled: boolean;
  variant: "default" | "outline";
  class: string;
  onPress: () => void;
}) {
  return (
    <Button
      testID={props.testID}
      accessibilityLabel={props.label}
      disabled={props.disabled}
      variant={props.variant}
      class={`px-2.5 ${FOCUS_FILL} ${props.class}`}
      onPress={props.onPress}
    >
      <Icon name={props.icon} class={props.spinning ? "animate-spin" : undefined} />
      <Text class="whitespace-nowrap">{props.label}</Text>
    </Button>
  );
}

export function DesktopConnectionRecovery(props: DesktopConnectionRecoveryProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const copy = () => COPY[props.variant];
  const local = () => props.variant === "local-unavailable";
  const remote = () => {
    const variant = props.variant;
    return variant === "remote-unreachable" || variant === "remote-wrong-service" || variant === "remote-incompatible";
  };
  const description = computed(() => {
    const key = copy();
    if (key === "localUnavailable" || key === "noDefaultConnection") {
      return t(`onboarding.desktopRecovery.${key}.description`);
    }
    const host = ((props.hostLabel?.trim() || props.hostUrl) && props.descriptionHost)
      || (!props.hostLabel?.trim() && props.hostUrl && props.redactedHostUrl)
      || t(key === "remoteUnreachable"
        ? "onboarding.desktopRecovery.placeholders.remoteServer"
        : "onboarding.desktopRecovery.placeholders.unknownServer");
    return t(`onboarding.desktopRecovery.${key}.description`, { host });
  });
  const state = () => props.serverUpdate ?? UPDATE_IDLE;
  const updating = () => state().kind === "updating";
  const busy = () => updating() || props.isRetrying === true;
  const title = () => t(`onboarding.desktopRecovery.${copy()}.title`);
  const retryLabel = () => t(props.isRetrying
    ? "onboarding.desktopRecovery.actions.retrying"
    : local()
      ? "onboarding.desktopRecovery.localUnavailable.retry"
      : "onboarding.desktopRecovery.remoteUnreachable.retry");

  return (
    <View testID={props.testID} class="h-full flex-col items-center justify-center p-8">
      <View class="w-full max-w-[448px] gap-6">
        <View class="items-center gap-3 text-center">
          <View testID={id("badge")} accessibilityElementsHidden class="rounded-full bg-status-warning p-3 text-status-warning opacity-15">
            <Icon name={remote() ? "server" : "macbook"} class="size-8" />
          </View>
          <Text testID={id("title")} role="header" accessibilityLevel={1} accessibilityLabel={title()} class="text-[20px] leading-[28px] font-semibold text-foreground">
            {title()}
          </Text>
          <Text testID={id("description")} class="max-w-[384px] text-center text-[14px] leading-[20px] text-muted-foreground">
            {description()}
          </Text>
        </View>

        {remote() && props.hostUrl && props.redactedHostUrl ? (
          <View testID={id("address")} class="gap-1 rounded-[9px] border border-border bg-background/50 p-3">
            <Text testID={id("address-label")} class="text-[12px] leading-[16px] text-muted-foreground">
              {t("onboarding.remoteConnection.field.serverAddress")}
            </Text>
            <Text testID={id("address-value")} class="min-w-0 truncate font-mono text-[14px] leading-[20px] text-foreground">
              {props.redactedHostUrl}
            </Text>
          </View>
        ) : null}

        <View class="gap-2">
          {props.onUpdateServer ? (
            <>
              <RecoveryAction
                testID={id("update")}
                label={t(updating()
                  ? "onboarding.desktopRecovery.remoteIncompatible.updatingServer"
                  : "onboarding.desktopRecovery.remoteIncompatible.updateServer")}
                icon={updating() ? "loader" : "download"}
                spinning={updating()}
                disabled={busy()}
                variant="default"
                class="w-full"
                onPress={() => props.onUpdateServer?.()}
              />
              {updating() ? (
                <Text testID={id("updating-hint")} class={`${META} text-center text-muted-foreground`}>
                  {t("onboarding.desktopRecovery.remoteIncompatible.updatingHint")}
                </Text>
              ) : null}
              <ServerUpdateFailure state={state()} testID={id("failure")} />
            </>
          ) : null}

          {(local() || props.variant === "remote-unreachable" || props.variant === "remote-incompatible") && props.onRetry ? (
            <RecoveryAction
              testID={id("retry")}
              label={retryLabel()}
              icon="refresh"
              spinning={props.isRetrying}
              disabled={busy()}
              variant={props.onUpdateServer ? "outline" : "default"}
              class="w-full"
              onPress={() => props.onRetry?.()}
            />
          ) : null}

          <View class="flex-row gap-2">
            {props.onUseLocal ? (
              <RecoveryAction
                testID={id("local")}
                label={t(local() ? "onboarding.desktopRecovery.localUnavailable.useLocal" : "onboarding.desktopRecovery.common.useLocal")}
                icon="macbook"
                disabled={busy()}
                variant="outline"
                class="flex-1"
                onPress={() => props.onUseLocal?.()}
              />
            ) : null}
            {props.onUseRemote ? (
              <RecoveryAction
                testID={id("remote")}
                label={t("onboarding.desktopRecovery.common.useRemote")}
                icon="server"
                disabled={busy()}
                variant="outline"
                class="flex-1"
                onPress={() => props.onUseRemote?.()}
              />
            ) : null}
          </View>
        </View>
      </View>
    </View>
  );
}
