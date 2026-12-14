import { effect, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { t } from "../lib/i18n";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";

export type GuestPopoverOwnerFrame = {
  readonly blocked: boolean;
};

export type GuestPopoverSheetProps = {
  height: number;
  label: string;
  ownerFrame?: GuestPopoverOwnerFrame | null;
  onClose: () => void;
  children: JSX.Element;
  testID?: string;
};

export function GuestPopoverSheet(props: GuestPopoverSheetProps) {
  effect(() => {
    if (props.ownerFrame?.blocked !== false) untracked(() => props.onClose());
  });

  return (
    <MobileOverlayPanel open title={props.label} onClose={props.onClose} closeLabel={t("dialog.common.actions.close")} scrollContent={false}>
      <View testID={props.testID} class="min-h-0 w-full max-h-full shrink overflow-hidden" style={{ height: props.height }}>
        {props.children}
      </View>
    </MobileOverlayPanel>
  );
}
