import { loadMermaidRenderers } from "@/components/chat/markdown/mermaidRenderers";

import { canSaveImages, saveImageFile } from "../host/save-image";
import { MarkdownMermaid } from "./markdown-mermaid";
import type { MarkdownMermaidProps } from "./markdown-mermaid";

type Renderers = NonNullable<MarkdownMermaidProps["renderers"]>;

const CONTROLS = { download: canSaveImages, copy: true, showPanZoomControls: true };
const KEPT_DRAWINGS = 100;
const drawings = new Map<string, string | null>();
let renderers: Renderers | null = null;

function kept(key: string, draw: () => string): string {
  let drawing = drawings.get(key);
  if (drawing === undefined) {
    try {
      drawing = draw();
    } catch {
      drawing = null;
    }
  } else {
    drawings.delete(key);
  }
  drawings.set(key, drawing);
  if (drawings.size > KEPT_DRAWINGS) {
    const [oldest] = drawings.keys();
    if (oldest !== undefined) drawings.delete(oldest);
  }
  if (drawing === null) throw new Error("This diagram cannot be drawn");
  return drawing;
}

const loadRenderers = async (): Promise<Renderers> => {
  const { renderMermaidASCII, renderMermaidSVG } = await loadMermaidRenderers();
  renderers ??= {
    renderMermaidASCII: (source) => kept(`ascii:${source}`, () => renderMermaidASCII(source)),
    renderMermaidSVG: (source, options) => kept(`svg:${source}`, () => renderMermaidSVG(source, options)),
  };
  return renderers;
};

const saveSvg = (svg: string, filename: string) => {
  void saveImageFile(filename, new Blob([svg], { type: "image/svg+xml;charset=utf-8" }))
    .catch((error) => console.error("Could not save the diagram", error));
};

export function MermaidDiagram(props: Omit<MarkdownMermaidProps, "renderers" | "loadRenderers" | "onDownloadSvg">) {
  return (
    <MarkdownMermaid
      {...props}
      mermaidControls={props.mermaidControls ?? CONTROLS}
      renderers={renderers}
      loadRenderers={loadRenderers}
      onDownloadSvg={saveSvg}
    />
  );
}
