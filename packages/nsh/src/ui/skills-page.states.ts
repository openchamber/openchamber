import type { DiscoveredSkill, SupportingFile } from "@/stores/useSkillsStore";

type Options = {
  kind?: "installed" | "draft" | "empty" | "catalog" | "unread" | "stale" | "loading" | "builtin" | "mcp";
  width?: number;
  rtl?: boolean;
  file?: "crlf" | "mixed" | "empty" | "pending" | "failure";
  create?: "fail" | "pending";
  save?: "pending" | "fail";
  remove?: "pending" | "fail";
  files?: boolean;
  noCheckout?: boolean;
};
const state = (name: string, options: Options = {}) => ({
  id: `skills-page-${name}`, width: options.width ?? 680, height: 900, direction: options.rtl ? "rtl" as const : "ltr" as const, options,
});

export const skillsPageStates = [
  state("installed", { files: true, file: "crlf" }),
  state("empty", { kind: "empty" }),
  state("catalog", { kind: "catalog" }),
  state("early-selection", { kind: "unread" }),
  state("stale-selection", { kind: "stale" }),
  state("loading", { kind: "loading" }),
  state("built-in", { kind: "builtin", files: true }),
  state("mcp", { kind: "mcp" }),
  state("draft", { kind: "draft" }),
  state("draft-files", { kind: "draft", files: true }),
  state("draft-no-checkout", { kind: "draft", noCheckout: true }),
  state("draft-creating", { kind: "draft", create: "pending" }),
  state("draft-create-failure", { kind: "draft", create: "fail" }),
  state("save-pending", { save: "pending" }),
  state("save-failure", { save: "fail" }),
  state("file-mixed", { files: true, file: "mixed" }),
  state("file-empty", { files: true, file: "empty" }),
  state("file-pending", { files: true, file: "pending" }),
  state("file-failure", { files: true, file: "failure" }),
  state("delete-pending", { files: true, remove: "pending" }),
  state("delete-failure", { files: true, remove: "fail" }),
  state("narrow", { width: 420 }),
  state("rtl", { width: 470, rtl: true }),
];

export const installedSkill: DiscoveredSkill = {
  id: "one", name: "one", path: "/repo/one/SKILL.md", scope: "user", source: "opencode",
};
export const secondSkill: DiscoveredSkill = { ...installedSkill, id: "two", name: "two", path: "/repo/two/SKILL.md" };
export const loadingSkill: DiscoveredSkill = { ...installedSkill, id: "loading", name: "loading", path: "/repo/loading/SKILL.md" };
export const builtInSkill: DiscoveredSkill = { ...installedSkill, id: "builtin", name: "built-in helper", path: "<built-in>" };
export const skillReference: SupportingFile = { name: "reference.txt", path: "reference.txt", fullPath: "/repo/one/reference.txt" };
export const makeSkill = (options: Options) => options.kind === "builtin" ? builtInSkill
  : options.kind === "mcp" ? { ...builtInSkill, id: "files:inspect", name: "files:inspect" }
  : options.kind === "loading" ? loadingSkill : installedSkill;
export const selectionFor = (options: Options) => {
  if (options.kind === "draft") return "new-skill";
  if (options.kind === "empty" || options.kind === "catalog") return null;
  return makeSkill(options).name;
};
export const skillFileContents = (options: Options) => options.file === "empty" ? ""
  : options.file === "mixed" ? "one\r\ntwo\nthree\r\n" : "two lines\r\nof text\r\n";
export const skillDraftFixture = (options: Options) => ({
  name: "new-skill", scope: "user" as const, source: "opencode" as const,
  description: "Підготувати документацію", instructions: "Draft body",
  pendingFiles: options.files ? [{ path: skillReference.path, content: "Draft file" }] : [],
});
