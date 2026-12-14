import { View } from "nsh";

import type { AccountKeysPrompt } from "@/lib/account/accountKeysPrompt";

import { t } from "../lib/i18n";
import { AccountKeysPanel } from "./account-keys-panel";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";

export type MobileAccountKeysSheetProps = {
  prompt?: AccountKeysPrompt | null;
  cancelAccountKeysPrompt?: () => void;
  testID?: string;
};

export function MobileAccountKeysSheet(props: MobileAccountKeysSheetProps) {
  const prompts = () => {
    const prompt = props.prompt;
    return prompt ? [prompt] : [];
  };

  return (
    <MobileOverlayPanel
      testID={props.testID}
      open={props.prompt != null}
      title={t(props.prompt?.need === "setup"
        ? "settings.account.machines.keys.setupTitle"
        : "settings.account.machines.keys.enrolmentTitle")}
      closeLabel={t("dialog.common.actions.close")}
      onClose={() => props.cancelAccountKeysPrompt?.()}
    >
      <Each of={prompts()} key={(prompt) => `${prompt.accountId}:${prompt.need}`}>
        {(prompt) => <View class="px-1 pb-1"><AccountKeysPanel prompt={prompt()} /></View>}
      </Each>
    </MobileOverlayPanel>
  );
}
