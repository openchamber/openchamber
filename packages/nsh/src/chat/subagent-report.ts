import { unwrapBackgroundResult } from "@/lib/opencode/background-result";

import { capToolOutputText } from "../ui/tool-renderers";

const TASK_ENVELOPE = /^\s*<task(?:\s[^>]*)?>/i;
const TASK_RESULT = /<task_result>\s*([\s\S]*?)\s*<\/task_result>/i;
const TASK_METADATA = /\n*<task_metadata>[\s\S]*?<\/task_metadata>\s*$/i;

export function subagentReport(output: string): string {
  const result = TASK_ENVELOPE.test(output) ? TASK_RESULT.exec(output)?.[1] ?? output : output;
  const report = unwrapBackgroundResult(result, "subagent") ?? result;
  return capToolOutputText(report.replace(TASK_METADATA, "").trimEnd());
}
