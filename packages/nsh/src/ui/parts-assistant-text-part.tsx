import { View } from "nsh";

import type { ToolPopupContent, StreamPhase } from "@/components/chat/message/types";
import { parseGeneratedJsonResult } from "@/components/chat/message/parts/generatedJsonResult";
import type { GuestLinkRule } from "@/lib/guests/links";
import { isInvisibleText } from "@/lib/invisibleText";
import type { Part } from "@/lib/opencode/model";

import { GeneratedJsonResultCard } from "./generated-json-result-card";
import { MarkdownRenderer } from "./markdown-renderer";

export type AssistantTextPartProps = {
  part: Part;
  sessionId?: string;
  messageId: string;
  streamPhase: StreamPhase;
  onShowPopup?: (content: ToolPopupContent) => void;
  range?: { start: number; end?: number };
  displayText?: string;
  guestLinks?: readonly GuestLinkRule[] | null;
  testID?: string;
};

type TextLikePart = Extract<Part, { type: "text" | "reasoning" }>;

const continuedGap = (text: string) => (/^\s*(#{1,6}\s|[^\n]+\n(=+|-+)\s*(\n|$))/.test(text) ? "mt-5" : "mt-[0.65rem]");

const textPart = (part: Part): TextLikePart | null => (part.type === "text" || part.type === "reasoning" ? part : null);

export default function AssistantTextPart(props: AssistantTextPartProps) {
  const fullText = () => textPart(props.part)?.text ?? "";
  const textContent = () => (props.range ? fullText().slice(props.range.start, props.range.end) : fullText());
  const isFinalized = () => textPart(props.part)?.time?.end !== undefined;
  const isStreaming = () => !isFinalized() && (props.streamPhase === "streaming" || props.streamPhase === "cooldown");
  const displayText = () => (isStreaming() ? (props.displayText ?? textContent()) : textContent());

  return () => {
    const part = textPart(props.part);
    if (!part) return null;
    const shown = displayText();
    if (isInvisibleText(shown)) return null;

    const generated = !isStreaming() && isFinalized() && !props.range ? parseGeneratedJsonResult(shown) : null;
    if (generated) {
      return (
        <View testID={props.testID} class="relative my-4">
          <GeneratedJsonResultCard result={generated} />
        </View>
      );
    }

    return (
      <View testID={props.testID} class={`relative ${props.range?.start ? continuedGap(shown) : "mt-1"} ${props.range?.end !== undefined ? "" : "mb-1"}`}>
        <MarkdownRenderer
          content={shown}
          part={part}
          messageId={props.messageId}
          isAnimated={false}
          isStreaming={isStreaming()}
          variant={part.type === "reasoning" ? "reasoning" : "assistant"}
          enableFileReferences={isFinalized()}
          onShowPopup={props.onShowPopup}
          guestLinks={part.type === "text" ? (props.guestLinks ?? []) : null}
        />
      </View>
    );
  };
}
