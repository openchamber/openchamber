type CommandTextareaState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    value: string[];
    open?: boolean;
    detectUrl?: boolean;
    previewTemplate?: string;
  };
};

export const mcpCommandTextareaStates: readonly CommandTextareaState[] = [
  {
    id: "mcp-command-textarea-base",
    width: 320,
    direction: "ltr",
    props: { value: ["npx", "-y"] },
  },
  {
    id: "mcp-command-textarea-empty",
    width: 320,
    direction: "ltr",
    props: { value: [], detectUrl: true },
  },
  {
    id: "mcp-command-textarea-narrow",
    width: 160,
    direction: "ltr",
    props: { value: ["npx", "@example/a-long-package-name-for-an-mcp-server"], open: true },
  },
  {
    id: "mcp-command-textarea-rtl",
    width: 320,
    direction: "rtl",
    props: {
      value: ["node", "server.js", "--label", "خادم الأدوات"],
      open: true,
      previewTemplate: "معاينة ({count} وسائط)",
    },
  },
];
