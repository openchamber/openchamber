export const mermaidLocale = "fr";
export const mermaidCode = 'graph LR\n  a[" "] --> b[" "]';
export const mermaidAsciiCode = "sequenceDiagram\n  Start->>End: Hello";
export const mermaidIncompleteCode = 'graph LR\n  a["Vérifier la configuration et préparer les dépendances avant de poursuivre';
export const mermaidInvalidCode = "not-a-diagram\n  invalide";

export const mermaidActions = [
  ["zoom-in", "markdownRenderer.mermaid.actions.zoomInTitle"],
  ["zoom-out", "markdownRenderer.mermaid.actions.zoomOutTitle"],
  ["reset", "markdownRenderer.mermaid.actions.resetViewTitle"],
  ["copy", "markdownRenderer.mermaid.actions.copyTitle"],
  ["download", "markdownRenderer.mermaid.actions.downloadSvgTitle"],
] as const;

type State = {
  id: `markdown-mermaid-${string}`;
  width: number;
  direction: "ltr" | "rtl";
  code: string;
  incomplete?: boolean;
  controls?: "all" | "copy" | "slot" | "svg";
  purpose?: "copy" | "image";
  preview?: boolean;
  asciiSample?: boolean;
};

export const markdownMermaidRows: readonly (readonly State[])[] = [
  [
    { id: "markdown-mermaid-base", width: 320, direction: "ltr", code: `${mermaidCode}\n  `, controls: "all", preview: true },
    { id: "markdown-mermaid-narrow", width: 160, direction: "ltr", code: mermaidCode },
    { id: "markdown-mermaid-rtl", width: 220, direction: "rtl", code: mermaidCode, controls: "slot" },
    { id: "markdown-mermaid-export", width: 200, direction: "ltr", code: mermaidCode, controls: "all", purpose: "image", preview: true },
  ],
  [
    { id: "markdown-mermaid-streaming", width: 224, direction: "ltr", code: mermaidIncompleteCode, controls: "copy", incomplete: true },
    { id: "markdown-mermaid-invalid", width: 200, direction: "ltr", code: mermaidInvalidCode, controls: "svg" },
    { id: "markdown-mermaid-empty", width: 132, direction: "ltr", code: "  \n", preview: true },
    { id: "markdown-mermaid-ascii", width: 278, direction: "ltr", code: mermaidAsciiCode, controls: "copy", asciiSample: true },
  ],
];

export const markdownMermaidStates = markdownMermaidRows.flat();

export function mermaidInput(state: State, ascii: boolean) {
  return {
    code: state.code,
    isIncomplete: Boolean(state.incomplete || (state.asciiSample && !ascii)),
    language: "mermaid",
  };
}

export function mermaidControls(state: State) {
  return {
    copy: state.controls === "all" || state.controls === "copy" || state.controls === "slot",
    download: state.controls === "all" || state.controls === "svg",
    showPanZoomControls: state.controls === "all" || state.controls === "svg",
  };
}
