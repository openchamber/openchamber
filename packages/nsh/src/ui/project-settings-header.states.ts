import type { ProjectEntry } from "@/lib/api/types";

export type ProjectSettingsHeaderState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  project: Pick<ProjectEntry, "id" | "label" | "icon" | "color" | "iconBackground" | "path">;
};

export const FIXTURE_PROJECT_ICONS = [
  { key: "code", Icon: "code-box", label: "Code" },
  { key: "terminal", Icon: "terminal-box", label: "Terminal" },
  { key: "rocket", Icon: "rocket", label: "Rocket" },
  { key: "flask", Icon: "flask", label: "Lab" },
  { key: "gamepad", Icon: "gamepad", label: "Game" },
  { key: "briefcase", Icon: "briefcase", label: "Work" },
  { key: "home", Icon: "home", label: "Home" },
  { key: "globe", Icon: "global", label: "Web" },
  { key: "leaf", Icon: "leaf", label: "Nature" },
  { key: "shield", Icon: "shield", label: "Security" },
  { key: "palette", Icon: "palette", label: "Design" },
  { key: "server", Icon: "server", label: "Server" },
  { key: "phone", Icon: "smartphone", label: "Mobile" },
  { key: "database", Icon: "database-2", label: "Data" },
  { key: "lightbulb", Icon: "lightbulb", label: "Idea" },
  { key: "music", Icon: "music", label: "Music" },
  { key: "camera", Icon: "camera", label: "Media" },
  { key: "book", Icon: "book-open", label: "Docs" },
  { key: "heart", Icon: "heart", label: "Favorite" },
  { key: "cpu", Icon: "cpu", label: "Hardware" },
  { key: "cloud", Icon: "cloud", label: "Cloud" },
  { key: "store", Icon: "store-2", label: "Store" },
  { key: "school", Icon: "graduation-cap", label: "Study" },
  { key: "chat", Icon: "chat-3", label: "Chat" },
  { key: "mail", Icon: "mail", label: "Mail" },
  { key: "map", Icon: "map-pin-2", label: "Places" },
  { key: "robot", Icon: "robot-2", label: "Bot" },
  { key: "ai", Icon: "brain-ai-3", label: "AI" },
  { key: "plugin", Icon: "puzzle-2", label: "Plugin" },
  { key: "tools", Icon: "tools", label: "Tools" },
  { key: "chart", Icon: "bar-chart-box", label: "Analytics" },
  { key: "writing", Icon: "pen-nib", label: "Writing" },
  { key: "image", Icon: "image-2", label: "Images" },
  { key: "film", Icon: "film", label: "Video" },
  { key: "trophy", Icon: "trophy", label: "Goals" },
  { key: "travel", Icon: "plane", label: "Travel" },
  { key: "coffee", Icon: "cup", label: "Coffee" },
  { key: "bug", Icon: "bug", label: "Bugs" },
  { key: "apple", Icon: "apple", label: "Apple" },
  { key: "android", Icon: "android", label: "Android" },
  { key: "windows", Icon: "windows", label: "Windows" },
  { key: "github", Icon: "github", label: "GitHub" },
  { key: "stack", Icon: "stack", label: "Stack" },
  { key: "finance", Icon: "bank", label: "Finance" },
  { key: "team", Icon: "team", label: "Team" },
  { key: "fire", Icon: "fire", label: "Hot" },
  { key: "planet", Icon: "planet", label: "Space" },
] as const;

export const FIXTURE_LEGACY_COLORS = { keyword: "syntax-keyword" } as const;

export const projectSettingsHeaderStates: readonly ProjectSettingsHeaderState[] = [
  {
    id: "project-settings-header-symbol", width: 480, direction: "ltr",
    project: { id: "proj-1", label: "openchamber", icon: "rocket", color: "#e5484d", iconBackground: null, path: "/Users/me/projects/openchamber" },
  },
  {
    id: "project-settings-header-plain", width: 480, direction: "ltr",
    project: { id: "proj-2", label: "notes", icon: null, color: null, iconBackground: null, path: "/Users/me/notes" },
  },
  {
    id: "project-settings-header-legacy-color", width: 480, direction: "ltr",
    project: { id: "proj-3", label: "website", icon: "code", color: "keyword", iconBackground: null, path: "/Users/me/projects/website" },
  },
  {
    id: "project-settings-header-long", width: 280, direction: "ltr",
    project: {
      id: "proj-4",
      label: "a-project-with-a-very-long-name-for-the-settings-header",
      icon: "terminal",
      color: "#3e63dd",
      iconBackground: null,
      path: "/Users/me/projects/clients/acme/a-project-with-a-very-long-name-for-the-settings-header/packages/web",
    },
  },
  {
    id: "project-settings-header-rtl", width: 480, direction: "rtl",
    project: { id: "proj-5", label: "مشروع الموقع", icon: "flask", color: "#30a46c", iconBackground: null, path: "/Users/me/projects/site" },
  },
];
