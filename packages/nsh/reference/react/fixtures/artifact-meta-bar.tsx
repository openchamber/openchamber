import { ArtifactMetaBar } from "@/components/views/files/previews/ArtifactMetaBar";
import { I18nProvider } from "@/lib/i18n";

import { artifactMetaBarStates } from "../../../src/ui/artifact-meta-bar.states";
import { Tag } from "./tag";

export function ArtifactMetaBarFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {artifactMetaBarStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <ArtifactMetaBar {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
