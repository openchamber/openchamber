import { PauseClock } from "@/components/ui/pause-clock";
import { Spinner } from "@/components/ui/spinner";

import { Tag } from "./tag";
import { spinnerStates } from "../../../src/ui/spinner.states";

export function SpinnerFixture() {
  return (
    <PauseClock paused>
      <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 16, padding: 16 }}>
        {spinnerStates.map((state) => (
          <Tag key={state.id} id={state.id}>
            <Spinner className={state.class} aria-label="Loading" />
          </Tag>
        ))}
      </div>
    </PauseClock>
  );
}
