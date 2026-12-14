export type McpIconState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {};
};

export const mcpIconStates: readonly McpIconState[] = [
  { id: "mcp-icon-base", width: 320, direction: "ltr", props: {} },
  { id: "mcp-icon-narrow", width: 160, direction: "ltr", props: {} },
  { id: "mcp-icon-rtl", width: 320, direction: "rtl", props: {} },
];
