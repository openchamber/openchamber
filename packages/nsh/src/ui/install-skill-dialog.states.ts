import type { SkillsCatalogItem, SkillsInstallResponse } from "@/lib/api/skills-catalog";
import type { ProjectEntry } from "@/lib/api/types";

export const INSTALL_SKILL_FRAME = { width: 640, height: 480 };
export const INSTALL_SKILL_UNIT = "install-skill-dialog";

export const installSkillProjects: ProjectEntry[] = [
  { id: "proj-app", path: "/Users/dev/app", label: "app" },
  { id: "proj-docs", path: "/Users/dev/docs" },
];

export const installSkillItems: SkillsCatalogItem[] = [
  {
    sourceId: "anthropics/skills",
    repoSource: "https://github.com/anthropics/skills",
    repoSubpath: "skills",
    gitIdentityId: "catalog-identity",
    skillDir: "skills/pdf",
    skillName: "pdf",
    description: "Read and fill PDF forms",
    installable: true,
    warnings: ["Runs Python scripts", "Needs network access"],
  },
];

const [pdf] = installSkillItems;
const plain = { ...pdf, warnings: undefined };

type InstallSkillState = {
  items: SkillsCatalogItem[];
  open: boolean;
  width: number;
  locale: "en" | "ar";
  projects?: ProjectEntry[];
  activeProjectId?: string;
  settings?: { directory: string | null; checkout: string | null };
  isInstalling?: boolean;
  response?: SkillsInstallResponse;
};

const base: InstallSkillState = {
  items: installSkillItems,
  open: true,
  width: INSTALL_SKILL_FRAME.width,
  locale: "en",
  projects: installSkillProjects,
  activeProjectId: "proj-app",
};

const installSkillStates = {
  "": base,
  closed: { ...base, open: false },
  empty: { ...base, items: [] },
  batch: {
    ...base,
    items: [
      plain,
      { ...plain, skillName: "docx", skillDir: "skills/docx" },
      { ...plain, sourceId: "team/skills", skillName: "review", skillDir: "skills/review" },
    ],
  },
  blocked: { ...base, items: [plain, { ...plain, skillName: "docx", skillDir: "skills/docx", installable: false }] },
  installing: { ...base, isInstalling: true },
  "no-projects": { ...base, projects: undefined, activeProjectId: undefined },
  "one-project": { ...base, projects: [installSkillProjects[1]] },
  "active-project": { ...base, activeProjectId: "proj-docs" },
  checkout: { ...base, settings: { directory: "/work/checkout", checkout: "/work/checkout" } },
  "no-checkout": { ...base, settings: { directory: "/nodes/123456789abc@settings", checkout: null } },
  "null-checkout": { ...base, settings: { directory: null, checkout: null } },
  narrow: { ...base, width: 320, items: [{ ...plain, skillName: "Review a long document with tables, diagrams and references" }] },
  rtl: { ...base, locale: "ar" },
  auth: { ...base, response: { ok: false, error: { kind: "authRequired", sshOnly: true, message: "" } } },
  "auth-message": { ...base, response: { ok: false, error: { kind: "authRequired", sshOnly: true, message: "SSH key expired" } } },
  failed: { ...base, response: { ok: false } },
  "failed-message": { ...base, response: { ok: false, error: { kind: "networkError", message: "Repository unreachable" } } },
  skipped: { ...base, response: { ok: true, skipped: [{ skillName: "pdf", reason: "already installed" }] } },
  conflicts: {
    ...base,
    response: { ok: false, error: { kind: "conflicts", message: "", conflicts: [{ skillName: "pdf", scope: "user", source: "opencode" }] } },
  },
} satisfies Record<string, InstallSkillState>;

export const installSkillUnits = Object.keys(installSkillStates).map((state) => state ? `${INSTALL_SKILL_UNIT}-${state}` : INSTALL_SKILL_UNIT);

export function installSkillState(unit: string): InstallSkillState {
  return Object.entries(installSkillStates).find(([name]) => name === unit.slice(INSTALL_SKILL_UNIT.length + 1))?.[1] ?? base;
}
