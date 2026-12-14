type GitRepositoryUnreadableStateState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  retrying?: boolean;
  props: { directory: string; message: string };
};

export const gitRepositoryUnreadableStateLocale = "fr";

export const gitRepositoryUnreadableStateLayout = { width: 1200, height: 320, padding: 16, gap: 12 };

export const gitRepositoryUnreadableStateStates: readonly GitRepositoryUnreadableStateState[] = [
  {
    id: "git-repository-unreadable-state-base",
    width: 500,
    direction: "ltr",
    props: { directory: "/workspace/repo", message: "fatal: unable to read .git/HEAD" },
  },
  {
    id: "git-repository-unreadable-state-retrying",
    width: 324,
    direction: "ltr",
    retrying: true,
    props: { directory: "/workspace/locked", message: "fatal: permission denied" },
  },
  {
    id: "git-repository-unreadable-state-empty",
    width: 288,
    direction: "ltr",
    props: { directory: "/workspace/no-details", message: "" },
  },
  {
    id: "git-repository-unreadable-state-long",
    width: 374,
    direction: "ltr",
    props: {
      directory: "/workspace/archive",
      message: [
        "fatal: impossible de lire le dépôt",
        "  /workspace/archive",
        "Lecture de .git/HEAD refusée.",
        "Lecture de .git/config refusée.",
        "Lecture de .git/index refusée.",
        "Lecture de .git/objects refusée.",
        "Lecture de .git/refs refusée.",
        "Lecture de .git/packed-refs refusée.",
        "Lecture de .git/logs refusée.",
        "Vérifiez les droits du dossier.",
      ].join("\n"),
    },
  },
  {
    id: "git-repository-unreadable-state-narrow",
    width: 240,
    direction: "ltr",
    props: {
      directory: "/workspace/narrow",
      message: "fatal: unable to read the repository\nPermission denied",
    },
  },
  {
    id: "git-repository-unreadable-state-rtl",
    width: 500,
    direction: "rtl",
    props: { directory: "/workspace/rtl", message: "fatal: unable to read .git/config" },
  },
];
