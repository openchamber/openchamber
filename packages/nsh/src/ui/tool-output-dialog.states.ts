import type { ToolPopupContent } from "@/components/chat/message/types";

export const TOOL_OUTPUT_FRAME = { width: 1024, height: 720 };

export type ToolOutputDialogState = {
  unit: string;
  id: string;
  popup: ToolPopupContent;
};

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

export const toolOutputDialogStates: readonly ToolOutputDialogState[] = [
  {
    unit: "tool-output-dialog",
    id: "tool-output-text",
    popup: {
      open: true,
      title: "Build output",
      content: "vite v6.0.0 building for production...\n✓ 1532 modules transformed.\ndist/index.html  0.46 kB\n✓ built in 4.21s",
      language: "text",
      metadata: { tool: "custom" },
    },
  },
  {
    unit: "tool-output-dialog-input",
    id: "tool-output-input",
    popup: {
      open: true,
      title: "bun run check",
      content: "Checked 412 files in 3.1s. No fixes applied.",
      metadata: { tool: "shell", input: { command: "bun run check -- --fast", description: "Run the checks" } },
    },
  },
  {
    unit: "tool-output-dialog-empty",
    id: "tool-output-empty",
    popup: { open: true, title: "git fetch", content: "", metadata: { tool: "bash" } },
  },
  {
    unit: "tool-output-dialog-json",
    id: "tool-output-json",
    popup: {
      open: true,
      title: "API response",
      content: JSON.stringify({ status: "ok", items: [{ id: 1, name: "first" }, { id: 2, name: "second" }], total: 2 }, null, 2),
      metadata: { tool: "fetch" },
    },
  },
  {
    unit: "tool-output-dialog-long-json",
    id: "tool-output-long-json",
    popup: { open: true, title: "long.json", content: JSON.stringify(Array.from({ length: 80 }, (_, index) => `run ${index + 1}`)) },
  },
  {
    unit: "tool-output-dialog-long-text",
    id: "tool-output-long-text",
    popup: { open: true, title: "long.diff", content: Array.from({ length: 120 }, (_, index) => `+line ${index + 1}`).join("\n"), language: "diff" },
  },
  {
    unit: "tool-output-dialog-image",
    id: "tool-output-image",
    popup: {
      open: true,
      title: "Screenshots",
      content: "",
      image: {
        url: PIXEL,
        filename: "home.png",
        gallery: [
          { url: PIXEL, filename: "home.png" },
          { url: PIXEL, filename: "settings.png" },
        ],
      },
    },
  },
  {
    unit: "tool-output-dialog-mermaid",
    id: "tool-output-mermaid",
    popup: {
      open: true,
      title: "Flow",
      content: "",
      mermaid: { url: "data:text/plain,graph", source: "graph TD\n  A[Start] --> B[Done]" },
    },
  },
];

export const toolOutputDialogState = (unit: string): ToolOutputDialogState | undefined => toolOutputDialogStates.find((state) => state.unit === unit);
