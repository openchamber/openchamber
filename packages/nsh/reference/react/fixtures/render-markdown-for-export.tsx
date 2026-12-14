import { useEffect, useState } from "react";

import { renderMarkdownForExport } from "@/components/chat/markdown/renderMarkdownForExport";
import { serializeRenderedMarkdown } from "@/components/chat/markdown/selectionMarkdown";

import { exportTextPreview, renderMarkdownForExportStates } from "../../../src/ui/render-markdown-for-export.states";

export function RenderMarkdownForExportFixture() {
  const [results, setResults] = useState<readonly string[]>();
  const [failed, setFailed] = useState<{ error: unknown }>();

  useEffect(() => {
    let active = true;
    void Promise.all(renderMarkdownForExportStates.map(async ({ text, options }) => {
      const rendered = await renderMarkdownForExport(text, options);
      return exportTextPreview(serializeRenderedMarkdown(rendered, "plain"));
    })).then((values) => {
      if (active) setResults(values);
    }, (error) => {
      if (active) setFailed({ error });
    });
    return () => { active = false; };
  }, []);

  if (failed) throw failed.error;
  if (!results) return null;

  return (
    <div className="flex flex-col items-start gap-2 bg-background p-4 text-foreground">
      {renderMarkdownForExportStates.map(({ id, direction, options }, index) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width: options.width || 720 }}>
          <div data-testid={id} className="min-h-[20px] whitespace-pre-wrap text-start text-[14px] leading-[20px]">
            {results[index]}
          </div>
        </div>
      ))}
    </div>
  );
}
