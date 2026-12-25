import { computed } from "nsh";

import { openSkillSettings } from "@/components/sections/skills/openSkillSettings";
import { isSkillFilePath } from "@/components/chat/work-status/loadedSkills";
import { getDirectoryForFilePath } from "@/lib/path-utils";
import { useSkillsStore } from "@/stores/useSkillsStore";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../state/bind";

const skills = select(useSkillsStore, (state) => state.skills);

export const promptSkillNames = computed(() => skills().map(({ name }) => name));

export function openPromptSkill(name: string, directory: string): void {
  const path = skills().find((skill) => skill.name === name)?.path;
  if (path === undefined) return;
  if (!isSkillFilePath(path)) openSkillSettings(name, directory);
  else useUIStore.getState().openContextFile(directory || getDirectoryForFilePath("", path) || "/", path);
}
