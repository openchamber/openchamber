import { Text, View } from "nsh";

import type { SelectableUnit } from "@/components/chat/messageSelection/selectableUnits";
import { fenceUiBlocks } from "@/components/chat/uiBlocks/taggedBlocks";
import { getProviderModelDisplayName } from "@/lib/modelDisplay";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { MESSAGE_COLUMN_WIDTH } from "../../chat/Transcript";
import { snapshot } from "../../state/bind";
import { MarkdownContent } from "../../ui/markdown-renderer";
import type { createMessageImage } from "./message-image";

function SelectionPicture(props: { units: readonly SelectableUnit[] }) {
  const markdownPrompts = snapshot(useUIStore).userMessageRenderingMode === "markdown";
  const providers = snapshot(useConfigStore).providers;
  const modelLabel = (providerId: string | null, modelId: string) =>
    getProviderModelDisplayName(providers.find((entry) => entry.id === providerId), modelId) || modelId;
  const markdown = (text: string) => <MarkdownContent content={fenceUiBlocks(text)} singleTilde={false} purpose="image" uiBlocks enableFileReferences={false} />;
  return (
    <View>
      {props.units.map((unit, index) => unit.kind === "prompt" ? (
        <View class={`items-end ${index > 0 ? "mt-8" : ""}`}>
          <View class="max-w-[85%] rounded-xl rounded-br-sm border border-primary/5 bg-chat-user-message-bg px-5 py-3">
            {markdownPrompts ? markdown(unit.text) : <Text class="whitespace-pre-wrap text-start text-[14px] leading-[24px] text-foreground/90">{unit.text}</Text>}
          </View>
        </View>
      ) : (
        <View class={`${index > 0 ? "mt-5" : "pt-1"} ${!unit.modelID && index === props.units.length - 1 ? "pb-1" : ""}`}>
          <View class="gap-1">{unit.segments.map(markdown)}</View>
          {unit.modelID ? <Text class="mt-2 text-[12.5px] leading-[18px] text-muted-foreground">{modelLabel(unit.providerID, unit.modelID)}</Text> : null}
        </View>
      ))}
    </View>
  );
}

export function createSelectionImage(image: ReturnType<typeof createMessageImage>, columnWidth: () => number | null) {
  if (!image.available) return undefined;
  return {
    target: image.target,
    share: (units: readonly SelectableUnit[]) =>
      image.deliver(`messages-${units[0].messageId}.png`, columnWidth() ?? MESSAGE_COLUMN_WIDTH, async () => () => <SelectionPicture units={units} />),
  };
}
