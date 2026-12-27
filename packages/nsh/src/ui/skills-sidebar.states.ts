import type { IntegrationPolicy } from "@/lib/opencode/projection";
import type { DiscoveredSkill } from "@/stores/useSkillsStore";

const skill = (name: string, attrs: Partial<DiscoveredSkill> = {}): DiscoveredSkill => ({
  id: name, name, path: `/skills/${name}/SKILL.md`, scope: "user", source: "opencode", renamable: true, ...attrs,
});

const mixed = [
  skill("release-notes", { scope: "project", group: "Publishing", description: "Prepare a release draft" }),
  skill("docs", { scope: "project", group: "Publishing", description: "Document the public API" }),
  skill("перевірка-дуже-довгого-заголовка-для-вузької-панелі", { scope: "project", description: "Check translated output" }),
  skill("blocked"),
  skill("switched-off"),
  skill("zebra", { group: "Alpha" }),
  skill("alpha", { group: "Alpha" }),
  skill("new-skill"),
  skill("new-skill-1"),
  skill("docs-copy"),
  skill("docs-copy-2"),
  skill("builtin-search", { path: "<built-in>", renamable: false }),
  skill("repo:inspect", { path: "<built-in>", renamable: false }),
  skill("readonly", { source: "agents", renamable: false }),
];

const policies: IntegrationPolicy[] = [
  { resource: "skill:blocked", effect: "deny", path: null },
  { resource: "skill:switched-off", effect: "deny", path: "/settings/policies.json" },
];

type Options = {
  width?: number;
  rtl?: boolean;
  touch?: boolean;
  scope?: "project" | "user" | "empty";
  delete?: "fail" | "pending";
  rename?: "fail";
  duplicate?: "fail";
};
const state = (key: string, options: Options = {}) => {
  const id = `skills-sidebar-${key}`;
  const skills = options.scope === "empty" ? [] : mixed.filter((entry) => !options.scope || entry.scope === options.scope)
    .map((entry) => entry.scope === "project" ? { ...entry, path: `/skills-fixture/${key}/.opencode${entry.path}` } : entry);
  return { id, directory: `/skills-fixture/${key}`, width: options.width ?? 340, height: 640, direction: options.rtl ? "rtl" as const : "ltr" as const, skills, policies, options };
};

export const skillsSidebarStates = [
  state("empty", { scope: "empty" }),
  state("default"),
  state("project-only", { scope: "project" }),
  state("user-only", { scope: "user" }),
  state("narrow", { width: 235 }),
  state("rtl", { width: 290, rtl: true }),
  state("touch", { touch: true }),
  state("delete-failed", { delete: "fail" }),
  state("delete-pending", { delete: "pending" }),
  state("rename-failed", { rename: "fail" }),
  state("duplicate-failed", { duplicate: "fail" }),
];
