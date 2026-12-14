import { FileTypeIcon } from "@/components/icons/FileTypeIcon";

import { fileTypeIconStates } from "../../../src/ui/file-type-icon.states";
import { LogoProviders } from "./openchamber-logo";
import { Tag } from "./tag";

export function FileTypeIconFixture() {
  return (
    <LogoProviders>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {fileTypeIconStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <FileTypeIcon filePath={props.filePath} extension={props.extension} className={props.class} />
            </Tag>
          </div>
        ))}
      </div>
    </LogoProviders>
  );
}
