import type { SkillInfo } from "./skill-autocomplete";

type State = {
  id: string;
  width: number;
  height: number;
  skills: readonly SkillInfo[];
  order?: readonly string[];
  query?: string;
  direction?: "rtl";
  loading?: boolean;
  below?: boolean;
  mobile?: boolean;
  denied?: string;
  column?: 0 | 1 | 2;
  interaction?: "open" | "closed" | "loading" | "loading-results";
};

const skills = [
  { name: "oc-scroll", scope: "project", description: "First   details" },
  { name: "review", scope: "user", description: "Review project changes" },
  { name: "system:lint", scope: "user", path: "<built-in>", description: "Check code style" },
  { name: "disabled-skill", scope: "user" },
] satisfies SkillInfo[];

const available = ["oc-scroll", "review", "system:lint"];

const overflow = Array.from({ length: 12 }, (_, index): SkillInfo => ({
  name: `task-${String(index).padStart(2, "0")}`,
  scope: "project",
}));

const narrowSkills = [
  {
    name: "überprüfen-der-vollständigen-projektkonfiguration",
    scope: "project",
    description: "Prüft die vollständige Projektkonfiguration und erstellt einen ausführlichen Bericht.",
  },
] satisfies SkillInfo[];

export const skillAutocompleteStates: readonly State[] = [
  { id: "skill-autocomplete-base", width: 420, height: 190, skills, order: available, denied: "disabled-skill", interaction: "open" },
  { id: "skill-autocomplete-closed", width: 320, height: 190, skills, order: available, denied: "disabled-skill", interaction: "closed", column: 2 },
  {
    id: "skill-autocomplete-loading", width: 320, height: 124, skills: [], loading: true, interaction: "loading", column: 2,
  },
  {
    id: "skill-autocomplete-loading-results", width: 320, height: 152, skills: [skills[0]],
    loading: true, interaction: "loading-results", column: 2,
  },
  { id: "skill-autocomplete-empty", width: 420, height: 124, skills, order: [], query: "missing", column: 1 },
  {
    id: "skill-autocomplete-ranked", width: 320, height: 184,
    skills: ["apple-design", "openspec-apply-change", "opsx-apply", "zebra"].map((name) => ({ name, scope: "user" })),
    query: "apply", order: ["opsx-apply", "openspec-apply-change", "apple-design"], column: 1,
  },
  {
    id: "skill-autocomplete-project-first", width: 320, height: 152,
    skills: [{ name: "apply", scope: "user" }, { name: "apple-design", scope: "project" }],
    query: "apply", order: ["apple-design", "apply"], column: 2,
  },
  {
    id: "skill-autocomplete-alphabetical", width: 420, height: 184,
    skills: [{ name: "zebra", scope: "user" }, { name: "beta", scope: "project" }, { name: "alpha", scope: "user" }],
    order: ["beta", "alpha", "zebra"],
  },
  { id: "skill-autocomplete-narrow", width: 280, height: 124, skills: narrowSkills, column: 1 },
  {
    id: "skill-autocomplete-rtl", width: 350, height: 124, direction: "rtl",
    skills: [{ name: "مراجعة", scope: "project", description: "مراجعة إعدادات المشروع قبل نشر التغييرات" }],
  },
  { id: "skill-autocomplete-overflow", width: 460, height: 304, skills: overflow, interaction: "open", column: 1 },
  { id: "skill-autocomplete-below", width: 320, height: 176, skills: overflow, below: true, column: 2 },
  { id: "skill-autocomplete-extension", width: 320, height: 124, skills: [{ name: "openchamber-extensions", scope: "user" }] },
  { id: "skill-autocomplete-mobile", width: 370, height: 168, skills: overflow, mobile: true },
  { id: "skill-autocomplete-mobile-below", width: 370, height: 188, skills: overflow, mobile: true, below: true },
];

export type SkillAutocompleteState = (typeof skillAutocompleteStates)[number];

export const skillAutocompleteColumns = [0, 1, 2].map((column) =>
  skillAutocompleteStates.filter((state) => !state.mobile && (state.column ?? 0) === column),
);
