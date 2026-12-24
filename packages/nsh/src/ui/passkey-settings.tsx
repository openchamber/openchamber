import { Text, View } from "nsh";

import type { StoredPasskey } from "@/lib/passkeys";
import { useUIStore } from "@/stores/useUIStore";
import { currentIntlLocale, t } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import { Icon } from "./icon";
import { Input, InputEscapeAction } from "./input/input";
import { createPasskeySettings } from "./passkey-settings-model";
import type { PasskeySettingsModel } from "./passkey-settings-model";
import { rowTooltip } from "./row-tooltip";
import { SettingsFieldRow, SettingsSection } from "./settings-section";

export type PasskeySettingsProps = {
  passkeySettings?: PasskeySettingsModel;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MUTED_META = `${META} text-muted-foreground`;
const GHOST = "font-normal text-muted-foreground hover:text-foreground focus-visible:bg-btn-ghost-bg-hover";

function formatTimestamp(timestamp: number | null) {
  if (!timestamp || !Number.isFinite(timestamp)) return t("settings.openchamber.passkeys.time.neverUsed");
  const preference = useUIStore((state) => state.timeFormatPreference);
  return new DateTimeFormat(currentIntlLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
    hour12: preference === "auto" ? undefined : preference === "12h",
  }).format(timestamp);
}

function PasskeyRow(props: { passkey: StoredPasskey; model: PasskeySettingsModel; testID?: string }) {
  const editing = () => props.model.editingId() === props.passkey.id;
  const removing = () => props.model.revokingId() === props.passkey.id;
  const renameLabel = () => t("settings.openchamber.passkeys.actions.rename");
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const submit = () => void props.model.rename(props.passkey);
  return (
    <View testID={props.testID}>
      <SettingsFieldRow
        label={editing() ? (
          <InputEscapeAction.Provider value={props.model.cancelEdit}>
            <Input
              testID={id("edit")}
              value={props.model.draft()}
              placeholder={props.passkey.label}
              size="compact"
              autoFocus
              disabled={props.model.renaming()}
              label={renameLabel()}
              onChange={props.model.changeDraft}
              onBlur={submit}
              submitBehavior="blurAndSubmit"
              onSubmit={submit}
            />
          </InputEscapeAction.Provider>
        ) : (
          <Text
            testID={id("name")}
            class="truncate"
            tooltip={rowTooltip(<Text>{props.passkey.label}</Text>)}
          >
            {props.passkey.label}
          </Text>
        )}
        alignEnd={false}
        controlClass="justify-between sm:flex-1"
      >
        <Text testID={id("time")} class={`${MUTED_META} min-w-0 shrink truncate`}>
          {props.passkey.lastUsedAt
            ? t("settings.openchamber.passkeys.item.lastUsed", { time: formatTimestamp(props.passkey.lastUsedAt) })
            : t("settings.openchamber.passkeys.item.added", { time: formatTimestamp(props.passkey.createdAt) })}
        </Text>
        <View class="flex-row shrink-0 items-center gap-1">
          {!editing() && (
            <View tooltip={props.model.renaming() ? undefined : rowTooltip(<Text>{renameLabel()}</Text>)}>
              <Button
                testID={id("rename")}
                variant="ghost"
                size="xs"
                onPress={() => props.model.edit(props.passkey)}
                disabled={props.model.renaming()}
                accessibilityLabel={renameLabel()}
                class={`${GHOST} px-1.5`}
              >
                <Icon name="pencil" class="size-4" />
              </Button>
            </View>
          )}
          <Button
            testID={id(removing() ? "removing" : "delete")}
            variant="ghost"
            size="xs"
            onPress={() => void props.model.revoke(props.passkey.id)}
            disabled={removing()}
            class={GHOST}
            label={removing() ? t("settings.openchamber.passkeys.actions.removing") : t("settings.common.actions.delete")}
          />
        </View>
      </SettingsFieldRow>
    </View>
  );
}

export function PasskeySettings(props: PasskeySettingsProps) {
  const model = props.passkeySettings ?? createPasskeySettings();
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return (
    <SettingsSection testID={props.testID} title={t("settings.openchamber.passkeys.title")}>
      <View class="gap-2">
        <View testID={id("device")}>
          <SettingsFieldRow label={t("settings.openchamber.passkeys.field.currentDevice")}>
            <Button
              testID={id(model.registering() ? "cancel-setup" : "add")}
              variant={model.registering() ? "secondary" : "outline"}
              size="xs"
              onPress={() => void model.register()}
              disabled={model.loading() || model.resetting()}
              class={model.registering()
                ? "font-normal focus-visible:bg-btn-secondary-bg-hover max-[1025px]:pointer-coarse:gap-1.5 max-[1025px]:pointer-coarse:px-2.5 max-[1025px]:pointer-coarse:rounded-[7px]"
                : "font-normal focus-visible:bg-btn-outline-bg-hover max-[1025px]:pointer-coarse:gap-1.5 max-[1025px]:pointer-coarse:px-2.5 max-[1025px]:pointer-coarse:rounded-[7px]"}
              label={model.registering()
                ? t("settings.openchamber.passkeys.actions.cancelSetup")
                : t("settings.openchamber.passkeys.actions.add")}
            />
            <Button
              testID={id(model.resetting() ? "signing-out" : "reset")}
              variant="ghost"
              size="xs"
              onPress={() => void model.reset()}
              disabled={model.loading() || model.registering() || model.resetting()}
              class={`${GHOST} max-[1025px]:pointer-coarse:gap-1.5 max-[1025px]:pointer-coarse:px-2.5 max-[1025px]:pointer-coarse:rounded-[7px]`}
              label={model.resetting()
                ? t("settings.openchamber.passkeys.actions.signingOut")
                : t("settings.openchamber.passkeys.actions.signOutEverywhere")}
            />
          </SettingsFieldRow>
        </View>

        {!model.enabled() ? (
          <Text testID={id("requirement")} class={MUTED_META}>
            {t("settings.openchamber.passkeys.state.uiPasswordRequired")}
          </Text>
        ) : !model.supportState?.supported ? (
          <Text testID={id("support")} class={MUTED_META}>{model.supportState?.reason}</Text>
        ) : null}

        {model.loading() ? (
          <Text testID={id("loading")} class={MUTED_META}>{t("settings.openchamber.passkeys.state.loading")}</Text>
        ) : model.passkeys().length === 0 ? (
          <Text testID={id("empty")} class={MUTED_META}>{t("settings.openchamber.passkeys.state.noneSaved")}</Text>
        ) : (
          <View class="gap-1 pt-1">
            {model.passkeys().map((passkey) => (
              <PasskeyRow testID={id(`key-${passkey.id}`)} passkey={passkey} model={model} />
            ))}
          </View>
        )}
      </View>
      {model.error() && (
        <View class="mt-1 py-1.5">
          <Text testID={id("error")} class={`${META} text-status-error`}>{model.error()}</Text>
        </View>
      )}
    </SettingsSection>
  );
}
