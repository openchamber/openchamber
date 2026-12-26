import { computed, effect, platform, View, windowSize } from "nsh";
import { isGuestAttachItem, isGuestLinkItem, isGuestToolItem } from "@openchamber/sdk";
import type { AttachIssueRequest, GuestItem } from "@openchamber/sdk";
import { useGuestsStore } from "@/lib/guests/store";
import { registerBackLayer } from "@/lib/mobileBackLayers";
import { pluginModeFromId } from "@/lib/surfaces/modes";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog/dialog";
import { MobileFullscreenSurface } from "./mobile-fullscreen-surface";
import { PluginPane } from "./plugin-pane";

export type GuestAttachDialogProps = {
  guestId: string | null;
  item?: GuestItem | null;
  onOpenChange: (open: boolean) => void;
  onAttach?: (issue: AttachIssueRequest) => void;
  onSessionStarted?: () => void;
  testID?: string;
};

const phone = platform.idiom === "phone" || platform.idiom === "pad";
const tablet = platform.idiom === "pad";

export function GuestAttachDialog(props: GuestAttachDialogProps) {
  const guests = select(useGuestsStore, (state) => state.guests);
  const guest = () => (props.guestId ? guests().find((entry) => entry.id === props.guestId) ?? null : null);
  const open = computed(() => Boolean(props.guestId));
  effect(() => {
    if (open()) return registerBackLayer(() => props.onOpenChange(false));
  });
  const name = () => guest()?.name ?? props.guestId ?? "";
  const item = () => props.item ?? null;

  const description = () => {
    const current = item();
    if (current === null || isGuestAttachItem(current)) return t("contextPanel.plugin.attachDialog.description");
    if (isGuestLinkItem(current)) return t("contextPanel.plugin.linkDialog.description");
    if (isGuestToolItem(current)) return t("contextPanel.plugin.toolDialog.description");
    return t("contextPanel.plugin.actionDialog.description");
  };

  const pane = () =>
    props.guestId ? (
      <PluginPane
        mode={pluginModeFromId(props.guestId)}
        surface="dialog"
        item={item()}
        onDismiss={() => props.onOpenChange(false)}
        onAttach={props.onAttach}
        onSessionStarted={props.onSessionStarted}
      />
    ) : null;

  if (phone) {
    return (
      <MobileFullscreenSurface
        open={open()}
        onClose={() => props.onOpenChange(false)}
        variant={tablet ? "dialog" : "fullscreen"}
        title={name()}
        ariaLabel={name() || undefined}
        disableEscapeDismiss
      >
        <View testID={props.testID} class="h-full min-h-0 min-w-0 overflow-hidden">
          {pane()}
        </View>
      </MobileFullscreenSurface>
    );
  }

  const height = () => windowSize().height * 0.7;

  return (
    <Dialog open={open()} onOpenChange={props.onOpenChange}>
      <DialogContent testID={props.testID} class={`h-[${height()}px] max-w-2xl overflow-hidden`}>
        <DialogHeader class="shrink-0">
          <DialogTitle>{name()}</DialogTitle>
          <DialogDescription>{description()}</DialogDescription>
        </DialogHeader>
        <View class="min-h-0 min-w-0 flex-1 overflow-hidden">{pane()}</View>
      </DialogContent>
    </Dialog>
  );
}
