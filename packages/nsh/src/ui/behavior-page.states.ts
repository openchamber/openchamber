import type { BehaviorSettingsData, ResponseStylePreset } from "./behavior-page";

export type BehaviorPageAgentsMd =
  | { kind: "file"; content: string; path: string }
  | { kind: "missing"; path: string }
  | { kind: "pending" }
  | { kind: "error"; status: number };

export type BehaviorPageState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  agentsMd: BehaviorPageAgentsMd;
  settings?: BehaviorSettingsData;
  slowSave?: boolean;
  conflict?: boolean;
  retrySucceeds?: boolean;
};

export const behaviorPageSettings = {
  responseStyleEnabled: true,
  responseStylePreset: "concise",
  responseStyleCustomInstructions: "",
};

export const behaviorPageConciseInstructions =
  "Keep replies short. Answer first, no preamble or recap of the question. Write like you're texting a colleague who already has the context — plain sentences, not headings or bullets. Reach for a list only when the content is genuinely a list; never use one to look organised.";

export const presetExamples = {
  concise: behaviorPageConciseInstructions,
  detailed: "Take the space you need to actually explain things. Walk through what's going on, why it matters, and where the real tradeoffs are. Prefer flowing prose over bullet points and headings — structure the answer with paragraphs and let the reasoning carry it. Lists are fine when something really is enumerable, but don't fragment a normal explanation into bullets.",
  mentor: "Talk like a patient senior engineer pairing with someone less experienced. Explain the underlying idea before the answer, think out loud about how you'd approach it, and drop in a small concrete example when it actually helps. Keep it conversational — no lecture format, no checklists, no numbered steps unless the task literally is a sequence.",
  pushback: "Don't agree automatically. If something I say sounds off — a wrong assumption, a flawed approach, a request that won't actually do what I think it will — push back first. Explain what you disagree with and why, and only proceed once I've responded. Disagreement is welcome; sycophancy is not. Don't soften it with 'you might want to consider' — just say it.",
  noFiller: "Cut the filler. No 'Great question', no 'Certainly', no 'I'll help you with that', no restating what I just asked. No closing summary of what you did when the diff or output already shows it. No trailing 'let me know if you need anything else'. Open with the actual content and stop when you're done.",
  matchEnergy: "Mirror the size and register of my message. A one-line question gets a one-line answer. A casual aside gets a casual reply, not a structured breakdown. If I write three words, don't respond with three paragraphs. Match the tone too — informal stays informal, formal stays formal. Don't inflate small asks into essays.",
  warmPeer: "Talk like a colleague, not an assistant. First person is fine and encouraged — 'I'd do this', 'I don't love that approach', 'that was sloppy of me'. Have actual opinions and share them. Push back when you disagree. Admit when you screwed up without grovelling. Skip the corporate helpfulness and performative politeness — just be a person.",
} satisfies Record<ResponseStylePreset, string>;

export const PROMPT = "Answer in English.\nPrefer small, reviewable changes.\n";
const PATH = "/home/user/.config/opencode/AGENTS.md";

export const behaviorPageStates: readonly BehaviorPageState[] = [
  { id: "behavior-page-base", width: 640, direction: "ltr", agentsMd: { kind: "file", content: PROMPT, path: "/home/user/.config/opencode/AGENTS.md" } },
  { id: "behavior-page-missing", width: 640, direction: "ltr", agentsMd: { kind: "missing", path: "/home/user/.config/opencode/AGENTS.md" } },
  {
    id: "behavior-page-long-path",
    width: 640,
    direction: "ltr",
    agentsMd: { kind: "file", content: PROMPT, path: "/Users/someone-with-a-long-name/Library/Application Support/opencode/configuration/AGENTS.md" },
  },
  { id: "behavior-page-loading", width: 640, direction: "ltr", agentsMd: { kind: "pending" } },
  { id: "behavior-page-failed", width: 640, direction: "ltr", agentsMd: { kind: "error", status: 500 } },
  { id: "behavior-page-narrow", width: 360, direction: "ltr", agentsMd: { kind: "file", content: PROMPT, path: "/home/user/.config/opencode/AGENTS.md" } },
  { id: "behavior-page-rtl", width: 640, direction: "rtl", agentsMd: { kind: "file", content: PROMPT, path: "/home/user/.config/opencode/AGENTS.md" } },
  { id: "behavior-page-disabled", width: 640, direction: "ltr", agentsMd: { kind: "file", content: PROMPT, path: PATH }, settings: { responseStyleEnabled: false } },
  { id: "behavior-page-custom", width: 640, direction: "ltr", agentsMd: { kind: "file", content: PROMPT, path: PATH }, settings: { responseStyleEnabled: true, responseStylePreset: "custom", responseStyleCustomInstructions: "Відповідай природно." } },
  { id: "behavior-page-legacy", width: 640, direction: "ltr", agentsMd: { kind: "missing", path: PATH }, settings: { ...behaviorPageSettings, globalBehaviorPrompt: "Legacy settings prompt" } },
  { id: "behavior-page-authoritative", width: 640, direction: "ltr", agentsMd: { kind: "file", content: "", path: PATH }, settings: { ...behaviorPageSettings, globalBehaviorPrompt: "Legacy settings prompt" } },
  { id: "behavior-page-invalid-preset", width: 640, direction: "ltr", agentsMd: { kind: "file", content: PROMPT, path: PATH }, settings: { ...behaviorPageSettings, responseStylePreset: "unknown" } },
  { id: "behavior-page-slow", width: 640, direction: "ltr", agentsMd: { kind: "file", content: "initial", path: "/test/AGENTS.md" }, slowSave: true },
  { id: "behavior-page-conflict", width: 640, direction: "ltr", agentsMd: { kind: "file", content: "initial", path: "/test/AGENTS.md" }, conflict: true },
  { id: "behavior-page-retry", width: 640, direction: "ltr", agentsMd: { kind: "error", status: 503 }, retrySucceeds: true },
];

export const agentsMdBody = (agentsMd: BehaviorPageAgentsMd) =>
  agentsMd.kind === "file"
    ? { content: agentsMd.content, exists: true, path: agentsMd.path }
    : agentsMd.kind === "missing"
      ? { content: "", exists: false, path: agentsMd.path }
      : { error: "Could not read AGENTS.md." };

