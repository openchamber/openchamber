import { OpenChamberToolOutput } from "@/components/chat/message/parts/OpenChamberToolOutput";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { OPEN_CHAMBER_DIRECTORY, openChamberToolOutputStates, openChamberToolPart } from "../../../src/ui/open-chamber-tool-output.states";

function RawToggle({ id }: { id: string }) {
  const { t } = useI18n();
  return (
    <button type="button" data-testid={`${id}-raw`} className="typography-meta text-muted-foreground">
      {t("chat.toolPart.openchamber.raw.show")}
    </button>
  );
}

export function OpenChamberToolOutputFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {openChamberToolOutputStates.map(({ id, width, direction, envelope, input }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <div data-testid={id} className="space-y-2">
              <OpenChamberToolOutput
                envelope={envelope}
                part={openChamberToolPart}
                input={input}
                directory={OPEN_CHAMBER_DIRECTORY}
                isMobile={false}
                rawToggle={<RawToggle id={id} />}
              />
            </div>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
