import type { StreamPhase } from "@/components/chat/message/types";
import type { Part } from "@/lib/opencode/model";

const base = { sessionID: "ses-1", messageID: "msg-1" };

const ANSWER = "The build failed because **two packages** pin different versions of `zod`.\n\n- Align both on 4.1\n- Rerun the checks";

export type AssistantTextPartState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  part: Part;
  streamPhase: StreamPhase;
  range?: { start: number; end?: number };
  displayText?: string;
};

const HELD = "The first block is fully written and committed.\n\nThe second block is still being written";
const HELD_COMMITTED = "The first block is fully written and committed.\n\n";

export const assistantTextPartStates: readonly AssistantTextPartState[] = [
  { id: "parts-assistant-text-part-final", width: 520, direction: "ltr", streamPhase: "completed", part: { ...base, id: "p-final", type: "text", text: ANSWER, time: { start: 1, end: 2 } } },
  { id: "parts-assistant-text-part-streaming", width: 520, direction: "ltr", streamPhase: "streaming", displayText: HELD_COMMITTED, part: { ...base, id: "p-stream", type: "text", text: HELD, time: { start: 1 } } },
  { id: "parts-assistant-text-part-cooldown", width: 520, direction: "ltr", streamPhase: "cooldown", displayText: HELD_COMMITTED, part: { ...base, id: "p-cool", type: "reasoning", text: HELD, time: { start: 1 } } },
  { id: "parts-assistant-text-part-streaming-held", width: 520, direction: "ltr", streamPhase: "streaming", displayText: "", part: { ...base, id: "p-held", type: "text", text: "Looking at the failing step, the first error is", time: { start: 1 } } },
  { id: "parts-assistant-text-part-sealed", width: 520, direction: "ltr", streamPhase: "streaming", part: { ...base, id: "p-sealed", type: "text", text: HELD, time: { start: 1, end: 2 } } },
  { id: "parts-assistant-text-part-reasoning", width: 520, direction: "ltr", streamPhase: "completed", part: { ...base, id: "p-reason", type: "reasoning", text: "The lockfile changed in the last commit, so the versions probably diverged there.", time: { start: 1, end: 2 } } },
  {
    id: "parts-assistant-text-part-commit",
    width: 520,
    direction: "ltr",
    streamPhase: "completed",
    part: { ...base, id: "p-commit", type: "text", text: '{"subject":"fix(build): align zod versions","highlights":["Pin zod 4.1 in both packages","Regenerate the lockfile"]}', time: { start: 1, end: 2 } },
  },
  {
    id: "parts-assistant-text-part-pr",
    width: 520,
    direction: "ltr",
    streamPhase: "completed",
    part: { ...base, id: "p-pr", type: "text", text: '{"title":"Align zod versions across packages","body":"Both packages now pin zod 4.1, and the lockfile is regenerated."}', time: { start: 1, end: 2 } },
  },
  {
    id: "parts-assistant-text-part-commit-range",
    width: 520,
    direction: "ltr",
    streamPhase: "completed",
    range: { start: 0 },
    part: { ...base, id: "p-commit-range", type: "text", text: '{"subject":"fix(build): align zod versions","highlights":[]}', time: { start: 1, end: 2 } },
  },
  { id: "parts-assistant-text-part-range-continues", width: 520, direction: "ltr", streamPhase: "completed", range: { start: 74 }, part: { ...base, id: "p-range-2", type: "text", text: ANSWER, time: { start: 1, end: 2 } } },
  { id: "parts-assistant-text-part-other-type", width: 520, direction: "ltr", streamPhase: "completed", part: { ...base, id: "p-agent", type: "agent", name: "build" } },
  { id: "parts-assistant-text-part-range", width: 520, direction: "ltr", streamPhase: "completed", range: { start: 0, end: 74 }, part: { ...base, id: "p-range", type: "text", text: ANSWER, time: { start: 1, end: 2 } } },
  { id: "parts-assistant-text-part-invisible", width: 520, direction: "ltr", streamPhase: "completed", part: { ...base, id: "p-empty", type: "text", text: "​​", time: { start: 1, end: 2 } } },
  { id: "parts-assistant-text-part-narrow", width: 200, direction: "ltr", streamPhase: "completed", part: { ...base, id: "p-narrow", type: "text", text: ANSWER, time: { start: 1, end: 2 } } },
  { id: "parts-assistant-text-part-rtl", width: 520, direction: "rtl", streamPhase: "completed", part: { ...base, id: "p-rtl", type: "text", text: "فشل البناء لأن **حزمتين** تثبتان إصدارين مختلفين.", time: { start: 1, end: 2 } } },
];
