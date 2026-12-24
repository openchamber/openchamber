import { effect, openUrl, platform, Scroll, signal, Text, View } from "nsh";

import type { AppLinkConfirmationChoice } from "@/components/chat/appLinkConfirmation";
import { getUrlScheme, isAppLinkUrl } from "@/lib/url";
import { useAppLinkTrustStore } from "@/stores/appLinkTrustStore";

import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";

export type AppLinkConfirmDialogProps = {
  request?: { url: string } | null;
  scheme?: string | null;
  settleAppLinkConfirmation?: (choice: AppLinkConfirmationChoice) => void;
  testID?: string;
};

export function AppLinkConfirmDialog(props: AppLinkConfirmDialogProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  let settled: AppLinkConfirmDialogProps["request"] = null;
  effect(() => {
    if (!props.request) settled = null;
  });
  const settle = (choice: AppLinkConfirmationChoice) => {
    const request = props.request;
    const complete = props.settleAppLinkConfirmation;
    if (!request || settled === request || !complete) return;
    settled = request;
    complete(choice);
  };
  const cancel = () => settle("cancel");
  const description = () => props.scheme
    ? t("chat.appLink.confirm.description", { scheme: `${props.scheme}://` })
    : t("chat.appLink.confirm.descriptionPlain");

  return (
    <Dialog
      open={Boolean(props.request)}
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        layerStyle={{ direction: direction() }}
        sheet={platform.idiom === "phone"}
        showCloseButton={false}
      >
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>{t("chat.appLink.confirm.title")}</DialogTitle>
          <DialogDescription testID={id("description")}>{description()}</DialogDescription>
        </DialogHeader>
        <Scroll class="min-h-0 shrink" focusable={false}>
          <View testID={id("url")} class="rounded-[9px] bg-surface-muted px-3 py-2">
            <Text class="break-all text-start text-[13px] leading-[21px] text-surface-foreground">
              {props.request?.url ?? ""}
            </Text>
          </View>
        </Scroll>
        <DialogFooter testID={id("footer")}>
          <Button
            testID={id("cancel")}
            variant="ghost"
            autoFocus
            class="focus-visible:bg-interactive-hover"
            onPress={cancel}
            label={t("chat.appLink.confirm.cancel")}
          />
          <Button
            testID={id("trust")}
            variant="outline"
            class={FOCUS_FILL}
            onPress={() => settle("trust")}
            label={t("chat.appLink.confirm.trustAndOpen")}
          />
          <Button
            testID={id("open")}
            variant="default"
            class={FOCUS_FILL}
            onPress={() => settle("open")}
            label={t("chat.appLink.confirm.open")}
          />
        </DialogFooter>
        <View
          testID={id("close")}
          role="button"
          accessibilityLabel={t("dialog.common.actions.close")}
          class="absolute top-2.5 end-2.5 z-10 size-7 items-center justify-center rounded-[7px] text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"
          onPress={cancel}
        >
          <Icon name="close" class="size-4" />
        </View>
      </DialogContent>
    </Dialog>
  );
}

export function useAppLinkConfirm(testID?: string) {
  const request = signal<{ url: string } | null>(null);
  const scheme = () => getUrlScheme(request()?.url ?? "");
  const open = (url: string) => {
    if (!isAppLinkUrl(url)) return;
    if (useAppLinkTrustStore.getState().isSchemeTrusted(getUrlScheme(url) ?? "")) void openUrl(url);
    else request.set({ url });
  };
  const settle = (choice: AppLinkConfirmationChoice) => {
    const url = request()?.url;
    request.set(null);
    if (!url || choice === "cancel") return;
    if (choice === "trust") useAppLinkTrustStore.getState().trustScheme(getUrlScheme(url) ?? "");
    void openUrl(url);
  };
  return {
    open,
    dialog: <AppLinkConfirmDialog testID={testID} request={request()} scheme={scheme()} settleAppLinkConfirmation={settle} />,
  };
}
