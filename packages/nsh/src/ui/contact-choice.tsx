import { signal, Text, View } from "nsh";

import type { SharePageGroup, ShareRecipient } from "@/lib/share-pages/api";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Spinner } from "./spinner";
import { toast } from "./toast";

export type ContactChoiceProps = {
  sessionId: string;
  callId: string;
  recipient: Pick<ShareRecipient, "recipientId" | "email" | "label" | "status">;
  onGroup: (group: SharePageGroup) => void;
  onTurnedOff: (error?: Error) => void;
  convertSharePageRecipientToLink?: (
    sessionId: string,
    callId: string,
    recipientId: string,
  ) => Promise<{ group: SharePageGroup } | { turnedOff: Error }>;
  busy?: boolean;
  testID?: string;
};

export function ContactChoice(props: ContactChoiceProps) {
  const converting = signal(false);
  const busy = () => converting() || props.busy === true;
  const buttonLabel = () => t("chat.sharePage.contact.useLink");

  const switchToLink = async () => {
    if (busy()) return;
    const convert = props.convertSharePageRecipientToLink;
    const failed = t("chat.sharePage.contact.failed");
    if (!convert) {
      toast.error(failed);
      return;
    }

    const { sessionId, callId, recipient, onGroup, onTurnedOff } = props;
    converting.set(true);
    try {
      const result = await convert(sessionId, callId, recipient.recipientId);
      if ("turnedOff" in result) onTurnedOff(result.turnedOff);
      else onGroup(result.group);
    } catch (error) {
      toast.error(failed, { description: error instanceof Error ? error.message : String(error) });
    } finally {
      converting.set(false);
    }
  };

  return (
    <View
      testID={props.testID}
      class="mt-1.5 items-start gap-2 rounded-[9px] bg-status-warning-background px-2.5 py-2 antialiased"
    >
      <Text class="max-w-full text-start text-[13px] leading-[19.5px] text-foreground">
        {props.recipient.status === "confirm"
          ? t("chat.sharePage.contact.keysChanged", { email: props.recipient.label })
          : t("chat.sharePage.contact.noAccount")}
      </Text>
      <Button
        testID={props.testID && `${props.testID}-use-link`}
        variant="outline"
        size="sm"
        disabled={busy()}
        accessibilityLabel={buttonLabel()}
        class={busy() ? "px-2" : "focus-visible:bg-btn-outline-bg-hover"}
        onPress={() => void switchToLink()}
      >
        {busy() ? <Spinner testID={props.testID && `${props.testID}-spinner`} class="size-3.5" /> : null}
        <Text>{buttonLabel()}</Text>
      </Button>
    </View>
  );
}
