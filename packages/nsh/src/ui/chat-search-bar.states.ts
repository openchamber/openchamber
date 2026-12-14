export type ChatSearchBarState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  query: string;
};

const states = [
  ["short", "ab"],
  ["loading", "pending"],
  ["no-results", "absent"],
  ["error", "failure"],
  ["unavailable", "offline"],
  ["index-too-short", "rejected"],
  ["single", "unique"],
  ["matches", "quokka"],
  ["narrow", "recherche dans une conversation avec une requête particulièrement longue"],
  ["rtl", "البحث في المحادثة"],
  ["empty", ""],
] as const;

export const chatSearchBarStates: readonly ChatSearchBarState[] = states.map(([name, query]) => ({
  id: `chat-search-bar-${name}`,
  width: name === "narrow" ? 244 : 416,
  direction: name === "rtl" ? "rtl" : "ltr",
  query,
}));

export function searchFixtureAnswer(query: string) {
  switch (query) {
    case "pending": return { status: "loading" } as const;
    case "failure": return { status: "error" } as const;
    case "offline": return { status: "unavailable" } as const;
    case "rejected": return { status: "too-short" } as const;
    default: {
      const matchCount = query === "quokka" ? 4 : query === "unique" ? 1 : 0;
      return { status: "ready", hits: matchCount ? [{ id: `${query}-message`, matchCount }] : [] } as const;
    }
  }
}
