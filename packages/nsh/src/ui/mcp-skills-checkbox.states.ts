export type McpSkillsCheckboxState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  enabled: boolean | null;
  failure?: "read" | "write";
};

export const mcpSkillsCheckboxFixtureLocale = "ar";

export const mcpSkillsCheckboxStates: readonly McpSkillsCheckboxState[] = [
  { id: "mcp-skills-checkbox-off", width: 400, direction: "ltr", enabled: false },
  { id: "mcp-skills-checkbox-on", width: 400, direction: "ltr", enabled: true },
  { id: "mcp-skills-checkbox-loading", width: 400, direction: "ltr", enabled: null },
  { id: "mcp-skills-checkbox-read-error", width: 400, direction: "ltr", enabled: null, failure: "read" },
  { id: "mcp-skills-checkbox-write-error", width: 400, direction: "ltr", enabled: true, failure: "write" },
  { id: "mcp-skills-checkbox-narrow", width: 112, direction: "ltr", enabled: false },
  { id: "mcp-skills-checkbox-rtl", width: 400, direction: "rtl", enabled: true },
];
