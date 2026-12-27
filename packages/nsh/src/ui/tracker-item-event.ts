import type { PressEvent } from "nsh";

import type { TrackerItemEvent } from "@/components/sourceBoard/openTrackerItem";

export const trackerItemEvent = ({ modifiers }: Pick<PressEvent, "modifiers">): TrackerItemEvent => ({
  metaKey: modifiers.platform, ctrlKey: modifiers.control, shiftKey: modifiers.shift, altKey: modifiers.alt,
});
