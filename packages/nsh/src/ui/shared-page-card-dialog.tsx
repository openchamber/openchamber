import { computed, untracked, View } from "nsh";

import type { ComposerReference } from "@/components/chat/composer/composerReferences";

import { direction, t } from "../lib/i18n";
import { Dialog, DialogContent } from "./dialog/dialog";
import { Icon } from "./icon";
import { SharedPageChip } from "./shared-page-chip";

type SharedPageReference = Extract<ComposerReference, { kind: "shared-page" }>;

export type SharedPageCardDialogProps = {
  reference: SharedPageReference | null;
  onChange: (next: SharedPageReference) => void;
  onClose: () => void;
  chipProps?: Omit<Parameters<typeof SharedPageChip>[0], "reference" | "onChange">;
  bottomSheet?: boolean;
  testID?: string;
};

export function SharedPageCardDialog(props: SharedPageCardDialogProps) {
  const open = computed(() => props.reference !== null);
  const title = () => {
    const reference = props.reference;
    return reference ? reference.title ?? t("chat.sharedPage.chip.label", { host: reference.host }) : "";
  };
  const close = () => {
    if (open()) props.onClose();
  };
  const chip = () => {
    if (!open()) return null;
    const initial = untracked(() => props.reference);
    return initial && (
      <SharedPageChip
        {...props.chipProps}
        reference={props.reference ?? initial}
        onChange={(next: SharedPageReference) => props.onChange(next)}
      />
    );
  };

  return (
    <Dialog open={open()} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent
        testID={props.testID}
        backdropTestID={props.testID ? `${props.testID}-backdrop` : undefined}
        accessibilityLabel={title()}
        layerStyle={{ direction: direction() }}
        sheet={props.bottomSheet}
        showCloseButton={false}
        class={props.bottomSheet ? "max-w-lg gap-0" : "max-w-md gap-0 p-3"}
      >
        {chip()}
        <View
          testID={props.testID ? `${props.testID}-close` : undefined}
          role="button"
          accessibilityLabel={t("dialog.common.actions.close")}
          class="absolute top-2.5 end-2.5 z-10 size-7 items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:text-foreground focus-visible:bg-interactive-hover"
          onPress={close}
        >
          <Icon name="close" />
        </View>
      </DialogContent>
    </Dialog>
  );
}
