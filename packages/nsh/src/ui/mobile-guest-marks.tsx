import { View } from "nsh";

import type { RowGuestMark } from "@/lib/guests/marks";
import type { openGuestSurface } from "@/lib/guests/open-surface";
import { pluginModeFromId } from "@/lib/surfaces/modes";

import { t } from "../lib/i18n";
import { GuestRowMarkIcon } from "./guest-row-marks";
import { toast } from "./toast";

export type MobileGuestMarksProps = {
  marks: readonly RowGuestMark[];
  onOpenRow: () => void;
  phonePanelGuestIds?: ReadonlySet<string>;
  openGuestSurface?: (options: Parameters<typeof openGuestSurface>[0]) => { ok: boolean };
  openExternalUrl?: (url: string) => void;
  testID?: string;
};

const ROW_GUEST_MARKS_SHOWN = 2;

export function MobileGuestMarks(props: MobileGuestMarksProps) {
  const press = (mark: RowGuestMark, label: string) => {
    if (mark.panel && props.phonePanelGuestIds?.has(mark.guestId)) {
      props.onOpenRow();
      if (props.openGuestSurface?.({ mode: pluginModeFromId(mark.guestId), directory: null, supported: true }).ok) return;
    }
    toast.info(label);
    if (mark.url) props.openExternalUrl?.(mark.url);
  };
  return () => {
    if (props.marks.length === 0) return null;
    return props.marks.slice(0, ROW_GUEST_MARKS_SHOWN).map((mark) => {
      const label = t("sessions.sidebar.session.guestMark.label", { name: mark.guestName, text: mark.text });
      return (
        <View
          testID={props.testID ? `${props.testID}-${mark.guestId}` : undefined}
          role="image"
          accessibilityLabel={label}
          focusable={false}
          hitSlop={8}
          onPress={() => press(mark, label)}
          class="relative shrink-0 flex-row items-center"
        >
          <GuestRowMarkIcon mark={mark} />
        </View>
      );
    });
  };
}
