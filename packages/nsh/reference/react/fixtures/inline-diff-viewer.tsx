import { InlineDiffViewer } from "@/components/views/diffView/InlineDiffViewer";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { inlineDiffViewerStates } from "../../../src/ui/inline-diff-viewer.states";
import { Tag, Tagger } from "./tag";

const tagParts = (root: HTMLElement) => {
  for (const { id } of inlineDiffViewerStates) {
    const unit = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!unit) continue;
    const columns = unit.firstElementChild?.children ?? [];
    const images = [...columns].filter((column) => column.querySelector("img, [role='status'], span"));
    const parts = images.length === 2 ? ["original", "modified"] : ["modified"];
    images.forEach((column, index) => {
      const part = parts[index];
      if (part && column.getAttribute("data-testid") !== `${id}-${part}`) column.setAttribute("data-testid", `${id}-${part}`);
    });
  }
};

export function InlineDiffViewerFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {inlineDiffViewerStates.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <Tag id={id}>
                <InlineDiffViewer {...props} wrapLines={false} hideWhitespace={false} />
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
