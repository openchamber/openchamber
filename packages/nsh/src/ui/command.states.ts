export type CommandFixtureItem = {
  id: string;
  label: string;
  group: string;
  shortcut?: string;
  keywords?: string[];
  disabled?: boolean;
};

export const commandItems: CommandFixtureItem[] = [
  { id: "new-session", label: "New session", group: "Suggestions", shortcut: "⌘N" },
  { id: "open-project", label: "Open project", group: "Suggestions", keywords: ["folder"] },
  { id: "settings", label: "Settings", group: "Suggestions", shortcut: "⌘," },
  { id: "archived", label: "Archived sessions", group: "Suggestions", disabled: true },
  { id: "theme-light", label: "Light theme", group: "Themes" },
  { id: "theme-dark", label: "Dark theme", group: "Themes" },
];

export const commandText = {
  placeholder: "Type a command or search…",
  empty: "No results found.",
  missing: "zzzz",
};
