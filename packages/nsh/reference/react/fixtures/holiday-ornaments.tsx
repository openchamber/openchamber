import { HolidayOrnamentIcon } from "@/components/ui/holidayOrnaments";

import { holidayOrnamentsStates } from "../../../src/ui/holiday-ornaments.states";
import { Tag } from "./tag";

export function HolidayOrnamentIconFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <style>{".holiday-ornaments-preview svg { display: block; width: 100%; height: 100%; }"}</style>
      {holidayOrnamentsStates.map(({ id, width, direction, iconWidth, iconHeight, ornaments }) => (
        <div key={id} dir={direction} data-testid={id} style={{ display: "flex", flexWrap: "wrap", gap: 8, width }}>
          {ornaments.map(({ id: ornamentId, ornament, variant }) => (
            <div key={ornamentId} className="holiday-ornaments-preview" style={{ flexShrink: 0, width: iconWidth, height: iconHeight }}>
              <Tag id={ornamentId}>
                <HolidayOrnamentIcon ornament={ornament} variant={variant} />
              </Tag>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
