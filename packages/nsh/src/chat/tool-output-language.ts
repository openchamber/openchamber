import { isShellTool } from "@/lib/opencode/tools";
import { detectToolOutputLanguage } from "@/lib/toolHelpers";

export const toolOutputLanguage = (tool: string, target: string | null): string =>
  isShellTool(tool) ? "bash" : detectToolOutputLanguage(tool, "", target ? { filePath: target } : undefined);
