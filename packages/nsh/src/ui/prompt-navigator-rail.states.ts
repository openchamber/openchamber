import type { Part } from "@/lib/opencode/model";

export type PromptNavigatorRailFrame = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  turns: string[];
  active: string | null;
  open?: "pointer";
  history?: "available" | "loading";
};

const shortTurns = ["t0", "t1", "t2"];
const manyTurns = Array.from({ length: 21 }, (_, index) => `t${index}`);
const longText = "Explain how the transcript keeps the selected prompt in view while earlier pages arrive, including the case where the current prompt is outside the viewport. The word quartz occurs only past the preview.";
const earlierTurns = ["e0", "e1"];

const textByTurn = new Map([
  ["t5", "The needle prompt"],
  ["t8", longText],
  ["r0", "اشرح كيف يبقى الطلب المحدد في موضعه عند تحميل الرسائل السابقة في المحادثة."],
  ["r1", "اعرض الملفات التي تغيّرت في هذه الجلسة."],
  ["long", longText],
  ["e0", "An earlier prompt"],
  ["e1", "Unrelated"],
]);

export const promptNavigatorRailSessionId = "prompt-navigator-fixture";

export const promptNavigatorTurnId = (state: PromptNavigatorRailFrame, turn: string) =>
  `${state.id.slice("prompt-navigator-rail-".length)}-${turn}`;

export function promptNavigatorRailParts(state: PromptNavigatorRailFrame, turns: string[]): Map<string, Part[]> {
  return new Map(turns.filter((turn) => turn !== "blank").map((turn) => {
    const id = promptNavigatorTurnId(state, turn);
    return [id, [{
      type: "text",
      id: `part-${id}`,
      sessionID: promptNavigatorRailSessionId,
      messageID: id,
      text: textByTurn.get(turn) ?? `Prompt ${turn.slice(1)}`,
    }]];
  }));
}

export const prependPromptNavigatorHistory = (turns: string[]) =>
  turns[0] === earlierTurns[0] ? turns : [...earlierTurns, ...turns];

export const promptNavigatorRailStates: readonly PromptNavigatorRailFrame[] = [
  { id: "prompt-navigator-rail-base", width: 350, height: 146, direction: "ltr", turns: shortTurns, active: "t1" },
  { id: "prompt-navigator-rail-open", width: 350, height: 146, direction: "ltr", turns: ["t0", "blank", "t2"], active: "t2", open: "pointer", history: "available" },
  { id: "prompt-navigator-rail-loading", width: 350, height: 146, direction: "ltr", turns: shortTurns, active: null, open: "pointer", history: "loading" },
  { id: "prompt-navigator-rail-search", width: 350, height: 304, direction: "ltr", turns: manyTurns, active: "t20", open: "pointer", history: "available" },
  { id: "prompt-navigator-rail-threshold", width: 350, height: 304, direction: "ltr", turns: manyTurns.slice(0, 20), active: "t19", open: "pointer" },
  { id: "prompt-navigator-rail-narrow", width: 190, height: 146, direction: "ltr", turns: ["long", "t1"], active: "long", open: "pointer" },
  { id: "prompt-navigator-rail-rtl", width: 190, height: 146, direction: "rtl", turns: ["r0", "r1"], active: "r1", open: "pointer" },
  { id: "prompt-navigator-rail-single", width: 90, height: 46, direction: "ltr", turns: ["t0"], active: "t0" },
  { id: "prompt-navigator-rail-five-ticks", width: 90, height: 46, direction: "ltr", turns: manyTurns, active: null },
  { id: "prompt-navigator-rail-empty", width: 90, height: 46, direction: "ltr", turns: [], active: null },
];

export const promptNavigatorRailRows = [
  promptNavigatorRailStates.slice(0, 3),
  promptNavigatorRailStates.slice(3, 7),
  promptNavigatorRailStates.slice(7),
];
