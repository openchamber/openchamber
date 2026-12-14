import type { OpenChamberEnvelope } from "@/components/chat/message/parts/openChamberToolEnvelope";
import type { ToolInput } from "@/lib/opencode/model";

export type LeadToolOutputState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  envelope: OpenChamberEnvelope;
  input?: ToolInput;
  isMobile: boolean;
};

const envelope = (action: string, data: OpenChamberEnvelope["data"]): OpenChamberEnvelope => ({ ok: true, action, data, errorMessage: undefined });

const BRIEF_FILE = ".openchamber/lead/brief.md";

export const leadToolOutputStates: readonly LeadToolOutputState[] = [
  {
    id: "lead-tool-output-brief-saved",
    width: 420,
    direction: "ltr",
    envelope: envelope("lead.brief", { saved: true, length: 412, limit: 3000, file: BRIEF_FILE }),
    input: { brief: "Port the sidebar first.\nThen the composer, behind the flag." },
    isMobile: false,
  },
  {
    id: "lead-tool-output-brief-edits",
    width: 420,
    direction: "ltr",
    envelope: envelope("lead.brief", { saved: true, length: 418, limit: 3000, file: BRIEF_FILE }),
    input: { edits: [{ find: "behind the flag", replace: "for everyone" }], strands: [{ id: "icons", text: "Icons land with the sidebar" }, { id: "old", close: true }] },
    isMobile: false,
  },
  {
    id: "lead-tool-output-brief-read",
    width: 420,
    direction: "ltr",
    envelope: envelope("lead.brief", { brief: "Ship the native sidebar.", strands: [{ id: "review", text: "Wait for the review" }], limit: 3000, empty: false, file: BRIEF_FILE }),
    isMobile: true,
  },
  {
    id: "lead-tool-output-brief-empty",
    width: 420,
    direction: "ltr",
    envelope: envelope("lead.brief", { brief: "", strands: [], limit: 3000, empty: true, file: BRIEF_FILE }),
    isMobile: false,
  },
  {
    id: "lead-tool-output-digest-read",
    width: 420,
    direction: "ltr",
    envelope: envelope("lead.digest", {
      empty: false,
      digest: {
        questions: [
          { id: "q1", title: "Default model", question: "Which model do new sessions use?", options: ["Opus", { label: "Sonnet" }], recommended: "Opus" },
          { id: "q2", close: true },
        ],
        tracks: [{ id: "t1", title: "Sidebar", line: "rows and marks" }, { id: "t2", title: "", line: "переклади бічної панелі, що не вміщуються в один рядок" }],
        news: [{ text: "The icons landed" }],
        suggestions: ["Split the composer port"],
      },
    }),
    isMobile: false,
  },
  {
    id: "lead-tool-output-digest-saved",
    width: 420,
    direction: "ltr",
    envelope: envelope("lead.digest", { saved: true, questions: ["q1"], tracks: ["t1"], news: 0, answeredRemoved: ["q0"], droppedFromSuggestions: ["Rewrite everything"] }),
    input: { questions: [{ id: "q1", title: "Release", question: "Cut the release today?" }], tracks: [{ id: "t1", title: "CI", line: "green" }] },
    isMobile: false,
  },
  {
    id: "lead-tool-output-rtl",
    width: 420,
    direction: "rtl",
    envelope: envelope("lead.digest", { empty: false, digest: { questions: [], tracks: [{ id: "t1", title: "Tests", line: "port the intent" }], news: [], suggestions: [] } }),
    isMobile: false,
  },
];
