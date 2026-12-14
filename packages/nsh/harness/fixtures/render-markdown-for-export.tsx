import { Storage, Text, View, host, resource } from "nsh";
import type { TextViewBlock, TextViewInline } from "nsh/base";

import { renderMarkdownForExport } from "../../src/ui/render-markdown-for-export";
import {
  codeSource, exportTextPreview, mermaidSource, openUiMediaSource, openUiSource, renderMarkdownForExportStates,
} from "../../src/ui/render-markdown-for-export.states";

const preparedHighlights = new Map([
  ["typescript", new Map([[codeSource, [{ type: "textStyle", color: "currentColor", content: [{ type: "text", text: codeSource }] }]]])],
  ["javascript", new Map([[codeSource, [{ type: "textStyle", color: "currentColor", content: [{ type: "text", text: codeSource }] }]]])],
] satisfies [string, Map<string, TextViewInline[]>][]);

const uiBlocks = new Map<string, TextViewBlock[]>([
  [openUiSource, [{ type: "paragraph", content: [{ type: "text", text: "Hello block" }] }]],
  [openUiMediaSource, [{
    type: "paragraph",
    content: [{ type: "image", alt: "Nested", src: "https://example.com/image.png?oc_url_token=fixture" }],
  }]],
]);

export const MARKDOWN_EXPORT_RESULTS_KEY = "render-markdown-for-export-results";

export function RenderMarkdownForExportFixture() {
  const results = resource(async ({ signal }) => {
    const renders = await Promise.all(renderMarkdownForExportStates.map(async ({ id, text, options, direction }) => ({
      id, direction, result: await renderMarkdownForExport(text, { ...options, preparedHighlights, uiBlocks }),
    })));
    if (host.params.reportMarkdownExport === "true" && !signal.aborted) {
      const plainCode = "plain fallback\n".repeat(1201).trimEnd();
      const extra = await Promise.all([
        renderMarkdownForExport(`\`\`\`typescript\n${plainCode}\n\`\`\``, { purpose: "image" }),
        renderMarkdownForExport(`\`\`\`openui-lang\n${openUiSource}\n\`\`\``, { purpose: "image", width: 0 }),
        renderMarkdownForExport(`\`\`\`openui-lang\n${openUiMediaSource}\n\`\`\``, { purpose: "image", uiBlocks }),
        renderMarkdownForExport(`\`\`\`mermaid\n${mermaidSource}\n\`\`\``, {
          purpose: "image",
          mermaidDiagrams: new Map([[mermaidSource, [{ type: "paragraph", content: [{ type: "text", text: "Start to End" }] }]]]),
        }),
      ]);
      if (!signal.aborted) await Storage.setItem(MARKDOWN_EXPORT_RESULTS_KEY, JSON.stringify([...renders.map(({ result }) => result), ...extra]));
    }
    return renders;
  });

  return (
    <View testID="fixture" class="self-start items-start gap-2 bg-background p-4 text-foreground">
      {results()?.map(({ id, direction, result }) => (
        <View testID={`${id}-frame`} style={{ width: result.width, direction }}>
          <Text testID={id} class="min-h-[20px] whitespace-pre-wrap text-start text-[14px] leading-[20px]">
            {exportTextPreview(result.text)}
          </Text>
        </View>
      ))}
    </View>
  );
}
