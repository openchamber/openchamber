import type { McpServerStatus } from "@/lib/opencode/model";
import type { DiscoveredSkill } from "@/stores/useSkillsStore";

export const catalogDirectory = "/workspace/catalog";

export const catalogFrames = [
  { id: "catalog", width: 1160, height: 640, direction: "ltr" },
  { id: "catalog-narrow", width: 650, height: 440, direction: "ltr" },
  { id: "catalog-rtl", width: 780, height: 440, direction: "rtl" },
] as const;

export const catalogServers = [
  { name: "linear", type: "remote", url: "https://mcp.linear.app/mcp", scope: "user" },
  { name: "atlassian", type: "remote", url: "https://mcp.atlassian.com/v2/mcp", scope: "user" },
  { name: "figma", type: "remote", url: "https://mcp.figma.com/mcp", scope: "user" },
  { name: "notion", type: "remote", url: "https://mcp.notion.com/mcp", scope: "user", disabled: true },
  { name: "canva", type: "remote", url: "https://mcp.canva.com/mcp", scope: "user" },
] as const;

export const catalogStatuses = {
  linear: { name: "linear", status: { status: "needs_auth", error: "Authorization required" } },
  atlassian: { name: "atlassian", status: { status: "failed", error: "The connection expired" } },
  figma: { name: "figma", status: { status: "connected" } },
} satisfies Record<string, McpServerStatus>;

export const outsideCatalogSkills: DiscoveredSkill[] = [
  { id: "pdf", name: "pdf", path: "/home/user/.claude/skills/pdf/SKILL.md", scope: "user", source: "claude" },
  { id: "pdf", name: "pdf", path: "/workspace/catalog/.agents/skills/pdf/SKILL.md", scope: "project", source: "agents" },
];

export const catalogPdfSkill: DiscoveredSkill = {
  id: "pdf", name: "pdf", path: "/home/user/.config/opencode/skills/pdf/SKILL.md", scope: "user", source: "opencode",
};
