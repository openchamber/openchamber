import { Clipboard, platform, signal, Text, View } from "nsh";

import { downloadBrowserFile } from "../host/download";
import { locale, t } from "../lib/i18n";
import { dateToLocaleDateString } from "../lib/i18n/intl";
import { Button } from "./button";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { SettingsGroupTitle } from "./settings-section";
import { toast } from "./toast";

export type RecoveryKitCopyResult = { ok: true } | { ok: false; error: string };

export type RecoveryKitPanelProps = {
  kit: string;
  kind: "setup" | "new-kit";
  email: string;
  busy: boolean;
  error: string | null;
  onConfirm: (check: string) => void;
  onCancel: () => void;
  copyText?: (value: string) => Promise<RecoveryKitCopyResult>;
  downloadKit?: (text: string, fileName: string) => void;
  testID?: string;
};

const CHECK_MAX_LENGTH = 8;
const FILE_NAME = "openchamber-recovery-kit.txt";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

async function clipboardCopy(value: string): Promise<RecoveryKitCopyResult> {
  const written = await Clipboard.writeText(value);
  return written === "failed" ? { ok: false, error: "" } : { ok: true };
}

function saveKit(text: string, fileName: string) {
  if (platform.os === "web") downloadBrowserFile(fileName, new Blob([text], { type: "text/plain;charset=utf-8" }));
}

export function RecoveryKitPanel(props: RecoveryKitPanelProps) {
  const check = signal("");
  const id = props.testID;
  const canConfirm = () => !props.busy && check().trim().length >= 4;

  const copy = async () => {
    const result = await (props.copyText ?? clipboardCopy)(props.kit);
    if (result.ok) toast.success(t("settings.account.storage.kit.copied"));
  };

  const download = () => {
    const text = t("settings.account.storage.kit.fileText", {
      email: props.email,
      date: dateToLocaleDateString(new Date(), locale()),
      kit: props.kit,
    });
    (props.downloadKit ?? saveKit)(text, FILE_NAME);
  };

  const submit = () => {
    const value = check().trim();
    if (canConfirm() && value) props.onConfirm(value);
  };

  const lines = () => {
    const groups = props.kit.split("-");
    return [groups.slice(0, 5).join("-"), groups.slice(5).join("-")];
  };

  return (
    <View testID={id} class="flex-col gap-3 rounded-md bg-tile-inset p-3">
      <View class="flex-col gap-1">
        <SettingsGroupTitle testID={part(id, "title")}>
          {props.kind === "setup" ? t("settings.account.storage.kit.title") : t("settings.account.storage.kit.newTitle")}
        </SettingsGroupTitle>
        <Text testID={part(id, "description")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning">
          {t("settings.account.storage.kit.description")}
        </Text>
        {props.kind === "new-kit" ? (
          <Text testID={part(id, "new-description")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
            {t("settings.account.storage.kit.newDescription")}
          </Text>
        ) : null}
      </View>
      <View class="flex-row flex-wrap items-center justify-between gap-3">
        <View
          testID={part(id, "kit")}
          selectable
          class="min-w-0 shrink rounded-md border border-interactive-border bg-surface-elevated px-3 py-1.5"
        >
          {lines().map((line, index) => (
            <Text
              testID={part(id, `kit-line-${index}`)}
              class="font-mono text-[16px] leading-[26px] tracking-wider text-foreground"
            >
              {line}
            </Text>
          ))}
        </View>
        <View class="flex-row flex-wrap gap-2">
          <Button testID={part(id, "copy")} size="sm" variant="outline" onPress={() => void copy()}>
            <View accessibilityElementsHidden><Icon name="file-copy" /></View>
            <Text>{t("settings.account.storage.kit.copy")}</Text>
          </Button>
          <Button testID={part(id, "download")} size="sm" variant="outline" onPress={download}>
            <View accessibilityElementsHidden><Icon name="download" /></View>
            <Text>{t("settings.account.storage.kit.download")}</Text>
          </Button>
        </View>
      </View>
      <View class="flex-col">
        <Text testID={part(id, "check-label")} class="relative top-[0.09375rem] text-[12.5px] leading-6 text-muted-foreground">
          {t("settings.account.storage.kit.checkLabel")}
        </Text>
        <View class="flex-row flex-wrap items-center gap-2">
          <Input
            testID={part(id, "check")}
            value={check()}
            onChange={(next) => check.set(next.slice(0, CHECK_MAX_LENGTH))}
            onSubmit={submit}
            placeholder={t("settings.account.storage.kit.checkPlaceholder")}
            label={t("settings.account.storage.kit.checkLabel")}
            class="w-28"
            inputClass="font-mono uppercase tracking-widest"
          />
          <Button
            testID={part(id, "confirm")}
            size="sm"
            disabled={!canConfirm()}
            onPress={submit}
            label={t("settings.account.storage.kit.confirm")}
          />
          <Button
            testID={part(id, "cancel")}
            size="sm"
            variant="ghost"
            disabled={props.busy}
            onPress={props.onCancel}
            label={t("settings.common.actions.cancel")}
          />
        </View>
      </View>
      <View testID={part(id, "error")} class="min-h-4">
        {props.error ? <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">{props.error}</Text> : null}
      </View>
    </View>
  );
}
