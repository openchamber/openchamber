export type LeadQuestionCardOption = { id: string; label: string; effect?: string };

export type LeadQuestionCardDraft = { pick?: string; note: string; noteOpen?: boolean; noteOnly?: boolean };

export type LeadQuestionCardAge = { key: "common.relative.justNow" } | { key: "common.relative.minutesAgoShort" | "common.relative.hoursAgoShort"; count: number };

export type LeadQuestionCardItem = {
  scope: string;
  list: "first" | "second";
  sent: boolean;
  id: string;
  title: string;
  about: string;
  question: string;
  options: readonly LeadQuestionCardOption[];
  recommended?: string;
  origin?: string;
  age: LeadQuestionCardAge;
  at: number;
  draft?: LeadQuestionCardDraft;
  disabled: boolean;
};

const prefix = "lead-question-card";

export const leadQuestionCardPart = (scope: string, part: string) => `${prefix}:${scope}:${part}`;

export const leadQuestionCardFixture = {
  firstListId: `${prefix}:first-list`,
  secondListId: `${prefix}:second-list`,
  tooltipId: `${prefix}:tooltip`,
  listWidth: 480,
  gap: 24,
  padding: 24,
  tooltipDelay: 300,
  tooltipSkipDelay: 150,
  typedNote: "Only while 1.x phones still sync",
} as const;

export const leadQuestionCardItems: readonly LeadQuestionCardItem[] = [
  {
    scope: "full",
    list: "first",
    sent: false,
    id: "relay",
    title: "Old relay endpoint",
    about: "Phones before **2.0** still sync through `/relay/v1`.",
    question: "Keep it for **one more release**?",
    options: [
      { id: "drop", label: "Drop it now", effect: "Phones on 1.x stop syncing" },
      { id: "keep", label: "Keep until 2.5", effect: "One more release of relay upkeep" },
      { id: "ask", label: "Ask the mobile team" },
    ],
    recommended: "Keep until 2.5",
    origin: "Relay cleanup",
    age: { key: "common.relative.minutesAgoShort", count: 5 },
    at: 1_765_000_000_000,
    disabled: false,
  },
  {
    scope: "noted",
    list: "first",
    sent: false,
    id: "docs",
    title: "Docs site migration",
    about: "",
    question: "Move the docs to the new site generator now?",
    options: [
      { id: "migrate", label: "Migrate now" },
      { id: "wait", label: "Wait for the redesign" },
    ],
    recommended: "Migrate now",
    age: { key: "common.relative.minutesAgoShort", count: 42 },
    at: 1_765_000_000_001,
    draft: { note: "After the release notes are out", noteOpen: true },
    disabled: false,
  },
  {
    scope: "disabled",
    list: "first",
    sent: false,
    id: "export",
    title: "Usage export format",
    about: "Finance imports the export into a spreadsheet.",
    question: "Which format should the export use?",
    options: [
      { id: "csv", label: "CSV", effect: "Opens in any spreadsheet" },
      { id: "json", label: "JSON", effect: "Keeps nested fields" },
    ],
    recommended: "CSV",
    origin: "Billing reports",
    age: { key: "common.relative.hoursAgoShort", count: 2 },
    at: 1_765_000_000_002,
    draft: { note: "Finance asked for CSV last time", noteOpen: true },
    disabled: true,
  },
  {
    scope: "plain",
    list: "second",
    sent: false,
    id: "lint",
    title: "Lint rule for empty catch blocks",
    about: "",
    question: "",
    options: [
      { id: "add", label: "Add the rule" },
      { id: "skip", label: "Skip it" },
    ],
    age: { key: "common.relative.justNow" },
    at: 1_765_000_000_003,
    disabled: false,
  },
  {
    scope: "staged",
    list: "second",
    sent: false,
    id: "cache",
    title: "Cache size limit",
    about: "",
    question: "How large may the cache grow?",
    options: [
      { id: "small", label: "256 MB" },
      { id: "large", label: "512 MB" },
    ],
    age: { key: "common.relative.minutesAgoShort", count: 12 },
    at: 1_765_000_000_004,
    draft: { pick: "512 MB", note: "Revisit after the perf series" },
    disabled: false,
  },
  {
    scope: "staged-note",
    list: "second",
    sent: false,
    id: "theme",
    title: "Default theme for new users",
    about: "",
    question: "",
    options: [
      { id: "light", label: "Light" },
      { id: "dark", label: "Dark" },
    ],
    age: { key: "common.relative.minutesAgoShort", count: 20 },
    at: 1_765_000_000_005,
    draft: { note: "Follow the system setting", noteOnly: true },
    disabled: false,
  },
  {
    scope: "staged-disabled",
    list: "second",
    sent: false,
    id: "retry",
    title: "Retry policy for failed uploads when the server answers with 503 and asks the app to wait",
    about: "",
    question: "",
    options: [
      { id: "backoff", label: "Retry three times with exponential backoff" },
      { id: "never", label: "Never retry" },
    ],
    age: { key: "common.relative.hoursAgoShort", count: 1 },
    at: 1_765_000_000_006,
    draft: { pick: "Retry three times with exponential backoff", note: "" },
    disabled: true,
  },
  {
    scope: "sent",
    list: "second",
    sent: true,
    id: "icons",
    title: "Icon set for the sidebar",
    about: "",
    question: "",
    options: [
      { id: "remix", label: "Remix" },
      { id: "lucide", label: "Lucide" },
    ],
    age: { key: "common.relative.hoursAgoShort", count: 3 },
    at: 1_765_000_000_007,
    draft: { pick: "Remix", note: "Matches the rest of the app" },
    disabled: true,
  },
  {
    scope: "sent-note",
    list: "second",
    sent: true,
    id: "onboarding",
    title: "Onboarding checklist",
    about: "",
    question: "",
    options: [
      { id: "show", label: "Show it" },
      { id: "hide", label: "Hide it" },
    ],
    age: { key: "common.relative.hoursAgoShort", count: 4 },
    at: 1_765_000_000_008,
    draft: { note: "Only for the first project", noteOnly: true },
    disabled: true,
  },
];

const full = (part: string) => leadQuestionCardPart("full", part);
const disabled = (part: string) => leadQuestionCardPart("disabled", part);
const staged = (part: string) => leadQuestionCardPart("staged", part);

export type LeadQuestionCardAction =
  | { do: "hover"; target: string }
  | { do: "click"; target: string }
  | { do: "tab-to"; target: string }
  | { do: "press"; key: "Enter" | " " }
  | { do: "type"; text: string }
  | { do: "touch-hold"; target: string; ms: number }
  | { do: "touch-release"; target: string };

export type LeadQuestionCardState = {
  id: string;
  actions: readonly LeadQuestionCardAction[];
  waitFor?: string;
  focus?: string;
  captureWithinMs?: number;
};

export const leadQuestionCardStates: readonly LeadQuestionCardState[] = [
  { id: "rest", actions: [] },
  { id: "title-hover", actions: [{ do: "hover", target: full("title-toggle") }] },
  { id: "details-open", actions: [{ do: "click", target: full("title-toggle") }], waitFor: `[data-testid="${full("details")}"]` },
  { id: "details-keyboard", actions: [{ do: "tab-to", target: full("title-toggle") }, { do: "press", key: "Enter" }], waitFor: `[data-testid="${full("details")}"]`, focus: full("title-toggle") },
  { id: "details-closed-again", actions: [{ do: "click", target: full("title-toggle") }, { do: "click", target: full("title-toggle") }] },
  { id: "option-hover-tooltip", actions: [{ do: "hover", target: full("option:drop") }], waitFor: `[data-testid="${leadQuestionCardFixture.tooltipId}"][data-open]:not([data-starting-style])` },
  { id: "recommended-focus-tooltip", actions: [{ do: "tab-to", target: full("option:keep") }], waitFor: `[data-testid="${leadQuestionCardFixture.tooltipId}"][data-open]:not([data-starting-style])`, focus: full("option:keep") },
  { id: "plain-option-hover", actions: [{ do: "hover", target: full("option:ask") }] },
  { id: "option-long-press", actions: [{ do: "touch-hold", target: full("option:drop"), ms: 700 }], waitFor: `[data-testid="${leadQuestionCardFixture.tooltipId}"][data-open]:not([data-starting-style])` },
  { id: "option-long-press-released", actions: [{ do: "touch-hold", target: full("option:drop"), ms: 700 }, { do: "touch-release", target: full("option:drop") }], waitFor: `[data-testid="${leadQuestionCardFixture.tooltipId}"][data-open]`, captureWithinMs: 1600 },
  { id: "note-toggle-hover", actions: [{ do: "hover", target: full("note-toggle") }] },
  { id: "note-open", actions: [{ do: "click", target: full("note-toggle") }], waitFor: `[data-testid="${full("note")}"]`, focus: full("note") },
  { id: "note-open-keyboard", actions: [{ do: "tab-to", target: full("note-toggle") }, { do: "press", key: "Enter" }], waitFor: `[data-testid="${full("note")}"]`, focus: full("note") },
  { id: "note-typed", actions: [{ do: "click", target: full("note-toggle") }, { do: "type", text: leadQuestionCardFixture.typedNote }], focus: full("note") },
  { id: "note-only-staged", actions: [{ do: "click", target: full("note-toggle") }, { do: "type", text: leadQuestionCardFixture.typedNote }, { do: "click", target: full("note-only") }], waitFor: `[data-testid="${full("change")}"]` },
  { id: "picked", actions: [{ do: "click", target: full("option:drop") }], waitFor: `[data-testid="${full("change")}"]` },
  { id: "picked-with-note", actions: [{ do: "click", target: full("note-toggle") }, { do: "type", text: leadQuestionCardFixture.typedNote }, { do: "click", target: full("option:keep") }], waitFor: `[data-testid="${full("answer-note")}"]` },
  { id: "picked-change", actions: [{ do: "click", target: full("option:drop") }, { do: "click", target: full("change") }], waitFor: `[data-testid="${full("title-toggle")}"]` },
  { id: "picked-with-note-change", actions: [{ do: "click", target: full("note-toggle") }, { do: "type", text: leadQuestionCardFixture.typedNote }, { do: "click", target: full("option:keep") }, { do: "click", target: full("change") }], waitFor: `[data-testid="${full("note")}"]` },
  { id: "staged-change-hover", actions: [{ do: "hover", target: staged("change") }] },
  { id: "staged-change", actions: [{ do: "click", target: staged("change") }], waitFor: `[data-testid="${staged("note")}"]` },
  { id: "disabled-details-open", actions: [{ do: "click", target: disabled("title-toggle") }], waitFor: `[data-testid="${disabled("details")}"]` },
  { id: "disabled-option-click", actions: [{ do: "click", target: disabled("option:json") }] },
];

export const leadQuestionCardUnits = leadQuestionCardStates.flatMap(({ id, actions }) =>
  actions.length > 0 && actions.every((action) => action.do === "click" || action.do === "type" || (action.do === "tab-to" && actions.length === 1))
    ? [{ id: `${prefix}-${id}`, actions }]
    : [],
);
