import { platform, Text, View, windowSize } from "nsh";

import type { useAccountConsentRequest } from "@/hooks/useAccountConsentRequest";

import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { FOCUS_FILL } from "./focus";
import { Spinner } from "./spinner";

export type AccountConsentPromptProps = Partial<ReturnType<typeof useAccountConsentRequest>> & {
  bottomSheet?: boolean;
  testID?: string;
};

export function AccountConsentPrompt(props: AccountConsentPromptProps = {}) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const sheet = () => {
    if (props.bottomSheet !== undefined) return props.bottomSheet;
    const { width, height } = windowSize();
    return (platform.os === "ios" || platform.os === "android") && Math.min(width, height) < 600;
  };
  const title = () => t("machineWork.consent.title");
  const description = () => {
    const current = props.current;
    if (!current) return "";
    return current.email
      ? t("machineWork.consent.body", { hub: current.hub, email: current.email })
      : t("machineWork.consent.bodyNoEmail", { hub: current.hub });
  };
  const failure = () => (props.failed ? t("machineWork.consent.failed") : undefined);
  const disabled = () => props.answering === true || props.answering === false;
  const answer = (allow: boolean) => {
    const current = props.current;
    if (current && !disabled()) void props.answer?.(current.id, allow);
  };

  return () => (props.current ? (
    <Dialog open>
      <DialogContent
        testID={props.testID}
        backdropTestID={part("backdrop")}
        class={sheet() ? "" : "sm:max-w-md"}
        layerStyle={{ direction: direction() }}
        sheet={sheet()}
        showCloseButton={false}
        closeOnEscape={false}
        closeOnBackdropPress={false}
      >
        <DialogHeader testID={part("header")}>
          <DialogTitle testID={part("title")}>{title()}</DialogTitle>
          <DialogDescription testID={part("description")}>{description()}</DialogDescription>
        </DialogHeader>
        <View
          testID={part("status")}
          accessibilityLiveRegion="polite"
          accessibilityLabel={failure()}
          class={sheet() ? "min-h-[20px] text-[14px] leading-[20px] text-destructive" : "min-h-[18px] text-[12.5px] leading-[18px] text-destructive"}
        >
          {failure() ? <Text>{failure()}</Text> : null}
        </View>
        <DialogFooter testID={part("footer")}>
          <Button
            testID={part("decline")}
            variant="outline"
            class={props.answering === false ? `${FOCUS_FILL} px-2.5` : FOCUS_FILL}
            accessibilityLabel={t("machineWork.consent.decline")}
            onPress={() => answer(false)}
            disabled={disabled()}
          >
            {props.answering === false ? <Spinner testID={part("decline-spinner")} /> : null}
            <Text>{t("machineWork.consent.decline")}</Text>
          </Button>
          <Button
            testID={part("allow")}
            class={props.answering === true ? `${FOCUS_FILL} px-2.5` : FOCUS_FILL}
            accessibilityLabel={t("machineWork.consent.allow")}
            onPress={() => answer(true)}
            disabled={disabled()}
          >
            {props.answering === true ? <Spinner testID={part("allow-spinner")} /> : null}
            <Text>{t("machineWork.consent.allow")}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ) : null);
}
