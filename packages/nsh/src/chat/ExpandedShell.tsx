import { Text, View } from "nsh";
import { ToolOutput, Transcript as NativeTranscript } from "openchamber-native";

import { t } from "../lib/i18n";
import { CopyToolOutputButton } from "../ui/copy-tool-output-button";
import { ToolScrollableSection } from "../ui/tool-scrollable-section";
import { TOOL_SURFACE_META_TEXT } from "../ui/tool-row-text";
import type { Row } from "./rows";

export function ExpandedShell(props: { row: () => Extract<Row, { kind: "tool" }> }) {
  const partId = () => props.row().partId;
  const command = () => NativeTranscript.shellCommand(partId())?.trim();
  const canCopy = () => props.row().status === "completed" && NativeTranscript.hasCopyableToolOutput(partId());
  const copyOutput = () => NativeTranscript.copyableToolOutput(partId());
  return (
    <View class="ms-2 min-w-0 gap-1 border-s border-tools-border pb-1 ps-[11px]">
      <If when={command()}>
        {(value) => <ToolScrollableSection maxHeightClass="max-h-60"><Text class="py-1 select-text whitespace-pre-wrap break-words font-mono text-[12px] leading-[18px] text-muted-foreground">{value()}</Text></ToolScrollableSection>}
      </If>
      <View class="relative min-h-7 min-w-0 ps-1.5 pe-8">
        <If when={props.row().status === "completed" && !NativeTranscript.hasCopyableToolOutput(partId())}
          else={<ToolOutput partId={partId()} language="bash" plainSurface />}>
          <Text class={`${TOOL_SURFACE_META_TEXT} text-muted-foreground`}>{t("chat.toolPart.noOutputProduced")}</Text>
        </If>
        <If when={canCopy()}>
          <View class="absolute inset-e-2 top-1 z-10">
            <CopyToolOutputButton output={copyOutput} />
          </View>
        </If>
      </View>
    </View>
  );
}
