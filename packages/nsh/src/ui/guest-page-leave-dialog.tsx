import { Text } from "nsh";

import { cancelGuestPageLeave, confirmGuestPageLeave, useGuestPageDirtyStore } from "@/lib/guests/page-dirty";
import { useGuestsStore } from "@/lib/guests/store";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { typography } from "./typography";

export function GuestPageLeaveDialog(props: { testID?: string }) {
  const pending = select(useGuestPageDirtyStore, (state) => state.pendingLeave);
  const guests = select(useGuestsStore, (state) => state.guests);
  const pageName = (guestId: string) => {
    const guest = guests().find((entry) => entry.id === guestId);
    return guest?.pageTitle ?? guest?.name ?? guestId;
  };
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return (
    <If when={pending()}>
      {(leave) => (
        <Dialog open onOpenChange={(open) => { if (!open) cancelGuestPageLeave(); }}>
          <DialogContent testID={part("popup")} showCloseButton={false} class="max-w-md" layerClass="z-[60]">
            <DialogHeader>
              <DialogTitle>{t("guestPage.unsaved.title")}</DialogTitle>
              <DialogDescription>{t("guestPage.unsaved.description", { name: pageName(leave().guestId) })}</DialogDescription>
            </DialogHeader>
            <If when={leave().reason}>
              {(reason) => <Text testID={part("reason")} class={`${typography("meta")} text-foreground`} style={{ writingDirection: "auto" }}>{reason()}</Text>}
            </If>
            <DialogFooter>
              <Button testID={part("stay")} autoFocus variant="outline" label={t("guestPage.unsaved.stay")} onPress={cancelGuestPageLeave} />
              <Button testID={part("leave")} variant="destructive" label={t("guestPage.unsaved.leave")} onPress={confirmGuestPageLeave} />
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </If>
  );
}
