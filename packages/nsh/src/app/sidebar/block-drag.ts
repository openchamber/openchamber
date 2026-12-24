import type { Accessor } from "nsh";

import { useSidebarBlockDragStore } from "@/components/session/sidebar/list/blockDrag";
import { sidebarComputerKey, type SessionSidebarBlock } from "@/components/session/sidebar/sessionSidebarBlocks";
import { PROJECTS_CAPTION_COLLAPSE_KEY, sidebarSectionActivityKey } from "@/components/session/sidebar/sessionSidebarRowModel";

import { select } from "../../state/bind";

const BUILTIN_KEYS = ["chats", "pinned", "work", "timeline", PROJECTS_CAPTION_COLLAPSE_KEY];

export function sidebarBlockDrag(input: {
  projectIds: Accessor<readonly string[]>;
  blocks: Accessor<readonly SessionSidebarBlock[]>;
  saved: Accessor<{ collapsedProjects: Set<string>; collapsedActivities: Set<string> }>;
}) {
  const kind = select(useSidebarBlockDragStore, (state) => state.kind);
  return {
    active: () => kind() !== null,
    movesSections: () => kind() === "section",
    collapsedProjects: () => (kind() === null ? input.saved().collapsedProjects : new Set(input.projectIds())),
    collapsedActivities: () => (kind() === "section"
      ? new Set([...BUILTIN_KEYS, ...input.blocks().flatMap((block) => {
        if (block.kind === "computer") return [sidebarComputerKey(block.nodeId)];
        return block.kind === "custom" || block.kind === "project-group" ? [sidebarSectionActivityKey(block.id)] : [];
      })])
      : input.saved().collapsedActivities),
  };
}
