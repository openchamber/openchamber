import type { McpCodemodeChoice, McpPoolChoice } from "@/stores/useMcpConfigStore";

export type McpAdvancedSharingFieldsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    mcpType: "local" | "remote";
    codemode: McpCodemodeChoice;
    pool: McpPoolChoice;
    cwd: string;
  };
};

const LONG_CWD = "/Users/someone/projects/openchamber/packages/servers/mcp/довгий-каталог-сервера-з-інструментами";

export const mcpAdvancedSharingFieldsStates: readonly McpAdvancedSharingFieldsState[] = [
  { id: "mcp-advanced-sharing-fields-local", width: 720, direction: "ltr", props: { mcpType: "local", codemode: "default", pool: "default", cwd: "" } },
  { id: "mcp-advanced-sharing-fields-local-set", width: 720, direction: "ltr", props: { mcpType: "local", codemode: "on", pool: "off", cwd: "~/projects/openchamber" } },
  { id: "mcp-advanced-sharing-fields-remote", width: 720, direction: "ltr", props: { mcpType: "remote", codemode: "off", pool: "on", cwd: "" } },
  { id: "mcp-advanced-sharing-fields-long", width: 720, direction: "ltr", props: { mcpType: "local", codemode: "default", pool: "default", cwd: LONG_CWD } },
  { id: "mcp-advanced-sharing-fields-narrow", width: 320, direction: "ltr", props: { mcpType: "local", codemode: "on", pool: "on", cwd: LONG_CWD } },
  { id: "mcp-advanced-sharing-fields-rtl", width: 720, direction: "rtl", props: { mcpType: "local", codemode: "default", pool: "off", cwd: "~/projects/openchamber" } },
];
