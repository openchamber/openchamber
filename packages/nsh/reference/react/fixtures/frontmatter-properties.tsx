import { FrontmatterProperties } from "@/components/chat/markdown/FrontmatterProperties";

import { frontmatterPropertiesRows, frontmatterPropertiesStates } from "../../../src/ui/frontmatter-properties.states";
import { Tag, Tagger } from "./tag";

function tagProperties(root: HTMLElement) {
  for (const { id } of frontmatterPropertiesStates) {
    const list = root.querySelector(`[data-testid="${id}-frame"] dl`);
    list?.querySelectorAll(":scope > div").forEach((row, index) => {
      const property = `${id}-property-${index}`;
      row.querySelector("dt")?.setAttribute("data-testid", `${property}-key`);
      const value = row.querySelector("dd");
      value?.setAttribute("data-testid", `${property}-value`);
      value?.querySelectorAll(":scope > span > span").forEach((item, itemIndex) => {
        item.setAttribute("data-testid", `${property}-value-item-${itemIndex}`);
      });
    });
  }
}

export function FrontmatterPropertiesFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {frontmatterPropertiesRows.map((row) => (
        <div key={row[0].id} style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
          {row.map(({ id, width, direction, props }) => {
            const style = { width, display: "flow-root", "--oc-ui-start": direction === "rtl" ? "right" : "left" };
            return (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={style}>
                <Tag id={id}><FrontmatterProperties {...props} /></Tag>
              </div>
            );
          })}
        </div>
      ))}
      <Tagger apply={tagProperties} />
    </div>
  );
}
