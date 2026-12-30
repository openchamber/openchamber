import { z } from 'zod';
import type { Message, Metadata, Part, ToolInput } from '@/lib/opencode/model';
import { isSkillTool } from '@/lib/opencode/tools';
import { pathOnUpstreamOf } from '@/lib/locations/location';
import { normalizeFilePath, toAbsoluteFilePath } from '@/lib/path-utils';

export type LoadedSkill = {
  id: string;
  name: string;
  directory?: string;
  inputPath?: string;
};

const optionalText = z.string().trim().min(1).optional().catch(undefined);
const skillCallInput = z.object({
  id: optionalText, name: optionalText, path: optionalText, filePath: optionalText, file_path: optionalText,
}).catch({});
const skillCallMetadata = z.object({ name: optionalText, directory: optionalText, dir: optionalText }).catch({});

const HOME_PATH = /^~(?:[\\/]|$)/;

export const parseSkillCall = (input: ToolInput, metadata?: Metadata) => {
  const args = skillCallInput.parse(input);
  const info = skillCallMetadata.parse(metadata ?? {});
  return {
    id: args.id,
    name: info.name ?? args.name,
    directory: info.directory ?? info.dir,
    inputPath: [args.path, args.filePath, args.file_path].find((path) => isSkillFilePath(path) && !HOME_PATH.test(path)),
  };
};

export const selectLoadedSkills = (messages: readonly Message[], parts: Record<string, Part[] | undefined>): LoadedSkill[] => {
  const loaded = new Map<string, LoadedSkill>();
  const add = (skill: LoadedSkill) => {
    const first = loaded.get(skill.id);
    if (!first) {
      loaded.set(skill.id, skill);
      return;
    }
    loaded.set(skill.id, {
      id: skill.id,
      name: first.name === first.id ? skill.name : first.name,
      directory: first.directory ?? skill.directory,
      inputPath: first.inputPath ?? skill.inputPath,
    });
  };
  for (const message of messages) {
    if (message.role === 'user') {
      message.skills?.forEach((skill) => add({ id: skill.id, name: skill.name }));
    } else if (message.role === 'skill') {
      add({ id: message.skill, name: message.name });
    } else if (message.role === 'assistant') {
      for (const part of parts[message.id] ?? []) {
        if (part.type !== 'tool' || !isSkillTool(part.tool) || part.state.status !== 'completed') continue;
        const { id, name, directory, inputPath } = parseSkillCall(part.state.input, part.state.metadata);
        if (!id) continue;
        add({ id, name: name ?? id, directory, inputPath });
      }
    }
  }
  return [...loaded.values()];
};

export const isSkillFilePath = (path: string | undefined): path is string => (
  path !== undefined && path.length > 0 && path !== '<built-in>' && !path.includes('://')
);

export const resolveSkillFilePath = (value: string | undefined): string | undefined => {
  if (!isSkillFilePath(value)) return undefined;
  const path = normalizeFilePath(value);
  if (!isSkillFilePath(path)) return undefined;
  return path.toLowerCase().endsWith('.md') ? path : `${path.replace(/\/$/, '')}/SKILL.md`;
};

export const resolveLoadedSkillTarget = (
  skill: LoadedSkill,
  installed: ReadonlyArray<{ id: string; name: string; path: string }>,
  directory?: string | null,
): { kind: 'file'; path: string } | { kind: 'settings'; name: string } => {
  const match = installed.find((entry) => entry.id === skill.id) ?? installed.find((entry) => entry.name === skill.name);
  const path = resolveSkillFilePath(match?.path?.trim() || skill.directory || skill.inputPath);
  if (path) return { kind: 'file', path: pathOnUpstreamOf(directory, toAbsoluteFilePath(directory, path)) };
  return { kind: 'settings', name: match?.name ?? skill.name };
};

export const sameLoadedSkills = (left: readonly LoadedSkill[], right: readonly LoadedSkill[]): boolean => (
  left.length === right.length
  && left.every((skill, index) => (
    skill.id === right[index].id && skill.name === right[index].name && skill.directory === right[index].directory
    && skill.inputPath === right[index].inputPath
  ))
);
