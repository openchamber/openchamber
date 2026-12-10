import { PauseClock } from "@/components/ui/pause-clock";
import { Spinner } from "@/components/ui/spinner";

import { Tag } from "./tag";

export function PauseClockFixture() {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16, padding: 16 }}>
      <PauseClock paused={false}>
        <Tag id="running"><Spinner /></Tag>
      </PauseClock>
      <PauseClock paused>
        <Tag id="paused"><Spinner /></Tag>
        <PauseClock paused={false}>
          <Tag id="nested"><Spinner /></Tag>
        </PauseClock>
      </PauseClock>
    </div>
  );
}
