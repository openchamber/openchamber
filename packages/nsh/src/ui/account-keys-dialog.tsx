import type { AccountKeysPrompt } from "@/lib/account/accountKeysPrompt";

import { t } from "../lib/i18n";
import { AccountKeysPanel } from "./account-keys-panel";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./dialog/dialog";

export type AccountKeysDialogProps = {
  prompt?: AccountKeysPrompt | null;
  cancelAccountKeysPrompt?: () => void;
  accountKeysPanelProps?: Omit<Parameters<typeof AccountKeysPanel>[0], "prompt">;
  testID?: string;
};

export function AccountKeysDialog(props: AccountKeysDialogProps) {
  const prompts = () => {
    const prompt = props.prompt;
    return prompt ? [prompt] : [];
  };
  const title = () => props.prompt?.need === "setup"
    ? t("settings.account.machines.keys.setupTitle")
    : t("settings.account.machines.keys.enrolmentTitle");
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;

  return (
    <Dialog
      open={props.prompt != null}
      onOpenChange={(open) => {
        if (!open && props.prompt) props.cancelAccountKeysPrompt?.();
      }}
    >
      <DialogContent
        testID={props.testID}
        backdropTestID={part("backdrop")}
        accessibilityLabel={title()}
        role="dialog"
        class="max-w-lg"
      >
        <DialogHeader testID={part("header")}>
          <DialogTitle testID={part("title")}>{title()}</DialogTitle>
        </DialogHeader>
        <Each of={prompts()} key={(prompt) => `${prompt.accountId}:${prompt.need}`}>
          {(prompt) => <AccountKeysPanel {...props.accountKeysPanelProps} prompt={prompt()} />}
        </Each>
      </DialogContent>
    </Dialog>
  );
}
