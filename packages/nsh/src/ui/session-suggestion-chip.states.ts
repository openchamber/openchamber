export type SessionSuggestionChipState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  suggestion: string | null;
  hidden?: boolean;
  hasSession?: false;
  rejectDismissal?: boolean;
};

export const sessionSuggestionChipStates: readonly SessionSuggestionChipState[] = [
  { id: "session-suggestion-chip-base", width: 320, direction: "ltr", suggestion: "Run the focused tests" },
  {
    id: "session-suggestion-chip-narrow",
    width: 160,
    direction: "ltr",
    suggestion: "Exécute les tests du compositeur, puis résume les résultats et les cas qui restent à vérifier.",
  },
  { id: "session-suggestion-chip-rtl", width: 320, direction: "rtl", suggestion: "شغّل الاختبارات ثم لخّص النتائج" },
  { id: "session-suggestion-chip-hidden", width: 320, direction: "ltr", suggestion: "Check the composer", hidden: true },
  { id: "session-suggestion-chip-empty", width: 320, direction: "ltr", suggestion: null },
  { id: "session-suggestion-chip-no-session", width: 320, direction: "ltr", suggestion: null, hasSession: false },
  {
    id: "session-suggestion-chip-retry",
    width: 320,
    direction: "ltr",
    suggestion: "Check the session metadata",
    rejectDismissal: true,
  },
];
