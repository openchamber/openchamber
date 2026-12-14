import type { StreamPhase } from "@/components/chat/message/types";
import type { Part } from "@/lib/opencode/model";

export type ReasoningPartState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  text: string;
  ended: boolean;
  streamPhase?: StreamPhase;
};

export const reasoningPartOf = (state: ReasoningPartState): Part => ({
  id: `part-${state.id}`,
  sessionID: "ses_reasoning",
  messageID: `msg-${state.id}`,
  type: "reasoning",
  text: state.text,
  time: state.ended ? { start: 1, end: 2 } : { start: 1 },
});

export const reasoningPartStates: readonly ReasoningPartState[] = [
  { id: "reasoning-part-done", width: 520, direction: "ltr", text: "The composer loses focus because the paste handler re-renders the editor", ended: true, streamPhase: "completed" },
  { id: "reasoning-part-streaming", width: 520, direction: "ltr", text: "Looking at the paste handler", ended: false, streamPhase: "streaming" },
  { id: "reasoning-part-cached", width: 520, direction: "ltr", text: "Cached reasoning without an end time", ended: false },
  { id: "reasoning-part-empty", width: 520, direction: "ltr", text: "   ", ended: true, streamPhase: "completed" },
  { id: "reasoning-part-narrow", width: 200, direction: "ltr", text: "A long summary that cannot fit in a narrow column and is truncated", ended: true, streamPhase: "completed" },
  { id: "reasoning-part-rtl", width: 520, direction: "rtl", text: "The composer loses focus because the paste handler re-renders the editor", ended: true, streamPhase: "completed" },
];
