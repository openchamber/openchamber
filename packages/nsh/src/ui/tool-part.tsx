import { computed } from "nsh";

import type { ToolPartProps } from "@/components/chat/message/parts/toolRow/types";
import { useGuestToolPresentation } from "@/lib/guests/tool-presentation";
import { readBackgroundShellID } from "@/lib/opencode/background-shell";
import { isExecuteTool, isShellTool, isSubagentTool, isTodoWriteTool, normalizeToolName, soleDirectCall, soleNamedCall } from "@/lib/opencode/tools";
import { getToolMetadata } from "@/lib/toolHelpers";

import { t } from "../lib/i18n";
import { BackgroundShellToolPartContent } from "./background-shell-tool-part-content";
import { ShellToolPartContent } from "./shell-tool-part-content";
import { SubagentToolPartContent, type SubagentToolPartContentProps } from "./subagent-tool-part-content";
import { ToolPartContent } from "./tool-part-content";
import { ToolPartErrorBoundary } from "./tool-part-error-boundary";

export type { ToolPartProps };

type SubagentProps = Pick<SubagentToolPartContentProps, "childSessionID" | "currentDirectory" | "openSubtask" | "stopSubagent">;

function ToolPart(props: ToolPartProps & SubagentProps & { testID?: string }) {
  const named = computed(() => {
    const { tool, state } = props.part;
    if (!isExecuteTool(tool) || !("metadata" in state)) return undefined;
    return soleNamedCall(state.metadata);
  });
  const direct = computed(() => {
    const { tool, state } = props.part;
    return !named() && state.status === "completed" && isExecuteTool(tool) ? soleDirectCall(state.metadata) : undefined;
  });
  const shown = computed(() => {
    const call = direct();
    const replacement = named() ?? (call && useGuestToolPresentation(call.tool) ? call : undefined);
    const part = props.part;
    return replacement ? { ...part, tool: replacement.tool, state: { ...part.state, input: replacement.input } } : part;
  });
  const toolName = computed(() => normalizeToolName(shown().tool) || "tool");
  const isShell = () => isShellTool(toolName());
  const shellID = computed(() => isShell() ? readBackgroundShellID(shown()) : undefined);
  const content = () => {
    const id = shellID();
    if (id) return <BackgroundShellToolPartContent {...props} part={shown()} shellID={id} />;
    if (isSubagentTool(toolName())) return <SubagentToolPartContent {...props} part={shown()} />;
    if (isShell()) return <ShellToolPartContent {...props} part={shown()} />;
    return <ToolPartContent {...props} part={shown()} />;
  };
  return (
    <ToolPartErrorBoundary
      displayName={isTodoWriteTool(toolName()) ? t("chat.workStatus.section.tasks") : getToolMetadata(toolName()).displayName}
      errorLabel={t("chat.toolPart.error")}
      resetKey={shown()}
      toolName={toolName()}
    >
      {content()}
    </ToolPartErrorBoundary>
  );
}

export default ToolPart;
