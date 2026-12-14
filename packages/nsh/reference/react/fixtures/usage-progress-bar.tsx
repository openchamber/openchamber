import { UsageProgressBar } from "@/components/sections/usage/UsageProgressBar";

import { usageProgressBarStates } from "../../../src/ui/usage-progress-bar.states";
import { Tag, Tagger } from "./tag";

export function UsageProgressBarFixture() {
  return (
    <div className="flex flex-col items-start gap-3 p-4">
      {usageProgressBarStates.map(({ id, width, direction, props }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
          <Tag id={id}>
            <UsageProgressBar {...props} />
          </Tag>
        </div>
      ))}
      <Tagger apply={(root) => {
        for (const { id } of usageProgressBarStates) {
          root.querySelector(`[data-testid="${id}-frame"] [role="progressbar"]`)?.setAttribute("data-testid", `${id}-fill`);
        }
      }} />
    </div>
  );
}
