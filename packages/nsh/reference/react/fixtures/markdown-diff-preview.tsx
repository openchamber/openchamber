import MarkdownDiffPreview from "@/components/chat/markdown/MarkdownDiffPreview";

import { markdownDiffPreviewColumns, markdownDiffPreviewStates } from "../../../src/ui/markdown-diff-preview.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

function tagPreviews(root: HTMLElement) {
  for (const { id } of markdownDiffPreviewStates) {
    const frame = root.querySelector(`[data-testid="${id}"]`);
    if (!frame) continue;
    Array.from(frame.children).forEach((entry, index) => {
      const entryID = `${id}-entry-${index + 1}`;
      entry.setAttribute("data-testid", entry.tagName === "PRE" ? `${id}-fallback` : entryID);
      entry.querySelector(":scope > .typography-meta")?.setAttribute("data-testid", `${entryID}-title`);
    });
  }
}

export function MarkdownDiffPreviewFixture() {
  return (
    <LogoProviders>
      <div className="inline-flex items-start gap-3 bg-background p-4 text-foreground">
        {markdownDiffPreviewColumns.map((column) => (
          <div key={column[0]?.id} className="flex flex-col items-start gap-3">
            {column.map(({ id, width, direction, props }) => (
              <div key={id} dir={direction} data-testid={id} style={{ width }}>
                <MarkdownDiffPreview source={props.source} />
              </div>
            ))}
          </div>
        ))}
      </div>
      <Tagger apply={tagPreviews} />
    </LogoProviders>
  );
}
