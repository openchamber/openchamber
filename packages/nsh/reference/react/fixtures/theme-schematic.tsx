import { ThemeSchematic } from "@/components/sections/openchamber/ThemeSchematic";
import { themeSchematicRows } from "../../../src/ui/theme-schematic.states";
import { Tag } from "./tag";

export function ThemeSchematicFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {themeSchematicRows.map((row) => (
        <div key={row[0].id} style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
          {row.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <Tag id={id}>
                <ThemeSchematic {...props} />
              </Tag>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
