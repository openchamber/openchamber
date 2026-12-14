export type GitDrillHeaderState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  title: string;
  meta: readonly string[];
  focusOnMount?: boolean;
  action?: "enabled" | "disabled";
};

export const gitDrillHeaderStates: readonly GitDrillHeaderState[] = [
  {
    id: "git-drill-header-focus",
    width: 320,
    direction: "ltr",
    title: "Update CI",
    meta: ["Nora Chen", "·", "5aeb3014"],
    focusOnMount: true,
  },
  {
    id: "git-drill-header-base",
    width: 320,
    direction: "ltr",
    title: "Fix terminal startup",
    meta: ["Sam Roy", "·", "1273da45"],
  },
  {
    id: "git-drill-header-action",
    width: 320,
    direction: "ltr",
    title: "#47 Update the documentation",
    meta: ["docs/quick-start"],
    action: "enabled",
  },
  {
    id: "git-drill-header-disabled-action",
    width: 320,
    direction: "ltr",
    title: "#48 Update the installer",
    meta: ["build/installer"],
    action: "disabled",
  },
  {
    id: "git-drill-header-empty",
    width: 320,
    direction: "ltr",
    title: "",
    meta: [],
  },
  {
    id: "git-drill-header-narrow",
    width: 164,
    direction: "ltr",
    title: "Réorganiser la documentation de démarrage pour les nouveaux contributeurs",
    meta: ["Camille Durand-Lefebvre", "·", "76e32af0"],
  },
  {
    id: "git-drill-header-rtl",
    width: 320,
    direction: "rtl",
    title: "إصلاح بدء التشغيل",
    meta: ["نورا علي", "·", "c4abd62b"],
  },
];
