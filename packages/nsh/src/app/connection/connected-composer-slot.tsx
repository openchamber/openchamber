import { ComposerSlot as Slot, type ComposerSlotProps } from "../../ui/composer-slot";
import { chatActionUnavailable } from "./action-availability";
import { ComposerOutageNotice } from "./server-outage";

export function ComposerSlot(props: ComposerSlotProps) {
  return <Slot {...props} connectionUnavailable={chatActionUnavailable()} connectionNotice={<ComposerOutageNotice />} />;
}
