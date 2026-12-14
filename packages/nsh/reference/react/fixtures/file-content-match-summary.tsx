import { FileContentMatchSummary } from "@/components/views/files/FileContentMatchSummary";
import type { CSSProperties } from "react";

import { fileContentMatchSummaryStates } from "../../../src/ui/file-content-match-summary.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

export function FileContentMatchSummaryFixture() {
  return (
    <LogoProviders>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {fileContentMatchSummaryStates.map(({ id, width, direction, props }) => {
          const style: CSSProperties & { "--oc-ui-start": "left" | "right" } = {
            width,
            "--oc-ui-start": direction === "rtl" ? "right" : "left",
          };
          return (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={style}>
              <FileContentMatchSummary {...props} />
            </div>
          );
        })}
      </div>
      <Tagger apply={(root) => {
        for (const { id } of fileContentMatchSummaryStates) {
          const summary = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
          summary?.setAttribute("data-testid", id);
          const row = summary?.firstElementChild;
          row?.children[1]?.setAttribute("data-testid", `${id}-name`);
          row?.children[2]?.setAttribute("data-testid", `${id}-directory`);
          row?.children[3]?.setAttribute("data-testid", `${id}-line`);
          summary?.lastElementChild?.setAttribute("data-testid", `${id}-preview`);
        }
      }} />
    </LogoProviders>
  );
}
