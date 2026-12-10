import { ChangedPathLabel } from "@/components/views/git/ChangedPathLabel";

import { changedPathLabelStates } from "../../../src/ui/changed-path-label.states";
import { Tagger } from "./tag";

export function ChangedPathLabelFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16 }}>
      {changedPathLabelStates.map(({ id, props, width, direction }) => (
        <div key={id} data-testid={`${id}-frame`} dir={direction} style={{ width: width ?? 480 }}>
          <ChangedPathLabel {...props} />
        </div>
      ))}
      <Tagger apply={(root) => {
        for (const { id } of changedPathLabelStates) {
          root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild?.setAttribute("data-testid", id);
        }
      }} />
    </div>
  );
}
