import { Clipboard, Image, Text, View } from "nsh";

import { safetyLink } from "@/lib/account/safetyLink";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { SettingsGroupTitle, SETTINGS_HELPER_CLASS } from "./settings-section";
import { toast } from "./toast";

export type SafetyCodeSectionProps = {
  code: string;
  accountId: string;
  root: string | null;
  qrDataUrl?: { text: string; url: string } | null;
  copyTextToClipboard?: (text: string) => Promise<{ ok: boolean }>;
  testID?: string;
};

async function writeCode(text: string): Promise<{ ok: boolean }> {
  return { ok: (await Clipboard.writeText(text)) !== "failed" };
}

export function SafetyCodeSection(props: SafetyCodeSectionProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const qrUrl = () => {
    const qr = props.qrDataUrl;
    const root = props.root;
    return root && qr?.text === safetyLink({ accountId: props.accountId, root }) ? qr.url : null;
  };
  const copyLabel = () => t("settings.account.storage.safetyCode.copy");
  const copy = async () => {
    const result = await (props.copyTextToClipboard ?? writeCode)(props.code);
    if (result.ok) toast.success(t("settings.account.storage.safetyCode.copied"));
    else toast.error(t("chat.sharePage.copyFailed"));
  };

  return (
    <View testID={props.testID} class="gap-1">
      <SettingsGroupTitle>{t("settings.account.storage.safetyCode.title")}</SettingsGroupTitle>
      <View class="flex-row flex-wrap items-center gap-3">
        {qrUrl() ? (
          <View
            testID={id("qr")}
            role="image"
            accessibilityLabel={t("settings.account.storage.safetyCode.qrAlt")}
            class="size-28 shrink-0 rounded-md bg-white p-1"
          >
            <Image src={qrUrl() ?? undefined} class="size-[6.5rem]" accessibilityElementsHidden fadeDuration={0} />
          </View>
        ) : null}
        <View class="min-w-0 shrink flex-row flex-wrap items-center gap-x-2">
          <Text
            testID={props.code ? id("code") : undefined}
            style={{ direction: "ltr", writingDirection: "ltr" }}
            class="shrink font-mono font-medium tracking-wide text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground"
          >
            {props.code}
          </Text>
          <View class="shrink-0" tooltip={<Text>{copyLabel()}</Text>}>
            <Button
              testID={id("copy")}
              size="xs"
              variant="ghost"
              class={`shrink-0 px-1.5 pointer-coarse:size-9 ${FOCUS_FILL}`}
              accessibilityLabel={copyLabel()}
              onPress={() => { void copy(); }}
            >
              <Icon name="file-copy" testID={id("copy-icon")} accessibilityElementsHidden class="size-3.5" />
            </Button>
          </View>
        </View>
      </View>
      <Text testID={id("description")} class={SETTINGS_HELPER_CLASS}>{t("settings.account.storage.safetyCode.description")}</Text>
    </View>
  );
}
