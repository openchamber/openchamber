import { Radio } from "@/components/ui/radio";

import { Tag } from "./tag";
import { radioStates } from "../../../src/ui/radio.states";

export function RadioFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 16, padding: 16 }}>
      {radioStates.map((state) => (
        <Tag key={state.id} id={state.id}>
          <Radio checked={state.checked} disabled={state.disabled} ariaLabel={state.label} onChange={() => {}} />
        </Tag>
      ))}
    </div>
  );
}
