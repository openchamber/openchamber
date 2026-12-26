import { z } from 'zod';
import type { MobileAppActions } from '@/apps/mobileAppContext';
import type { RuntimeAPIs } from '@/lib/api/types';
import { getDirectoryForFilePath, isFilePathWithinDirectory, normalizeFilePath, toAbsoluteFilePath } from '@/lib/path-utils';
import { isSkillTool, normalizeToolName, toolDescription } from '@/lib/opencode/tools';
import { useUIStore } from '@/stores/useUIStore';
import type { TurnActivityRecord } from '../../lib/turns/types';
import { isSkillFilePath } from '../../work-status/loadedSkills';

const optionalString = z.string().optional();
const optionalNumber = z.number().optional();
const nonBlank = (value: string | undefined) => value?.trim() ? value : null;

export const isActivityRunning = (activity: TurnActivityRecord): boolean => {
    if (activity.kind !== 'tool' || activity.part.type !== 'tool') return false;
    const status: string = activity.part.state.status;
    if (['completed', 'error', 'aborted', 'failed', 'timeout', 'cancelled'].includes(status)) return false;
    if (status === 'running' || status === 'pending' || status === 'started') return true;
    return activity.endedAt === undefined;
};

export const getToolFilePath = (activity: TurnActivityRecord): string | null => {
    if (activity.part.type !== 'tool') return null;
    const { state } = activity.part;
    const { input } = state;
    const metadata = 'metadata' in state ? state.metadata : undefined;
    const path = input?.filePath || input?.file_path || input?.path || metadata?.filePath || metadata?.file_path || metadata?.path;
    return nonBlank(optionalString.safeParse(path).data);
};

export const getToolReadOffset = (activity: TurnActivityRecord): number | undefined => {
    if (activity.part.type !== 'tool') return undefined;
    const { state } = activity.part;
    const { input } = state;
    const metadata = 'metadata' in state ? state.metadata : undefined;
    const offset = optionalNumber.safeParse(input?.offset).data
        ?? optionalNumber.safeParse(input?.line).data
        ?? optionalNumber.safeParse(metadata?.offset).data
        ?? optionalNumber.safeParse(metadata?.line).data;
    return offset !== undefined && offset > 0 ? Math.floor(offset) : undefined;
};

const resolveSkillFilePath = (skillPathOrDir: string): string => {
    const path = normalizeFilePath(skillPathOrDir);
    return path && !path.toLowerCase().endsWith('/skill.md') ? `${path}/SKILL.md` : path;
};

type Skill = { name: string; id: string; path: string };
export const indexToolSkills = (skills: readonly Skill[]) => {
    const index = new Map(skills.map((skill) => [skill.name, skill]));
    for (const skill of skills) index.set(skill.id, skill);
    return index;
};

export type SkillEntry = { name: string; path?: string; settings?: string; offset?: number };

export function getToolSkillEntries(
    tool: string,
    activities: readonly TurnActivityRecord[],
    skills: ReadonlyMap<string, Skill> | undefined,
): SkillEntry[] {
    const entries: SkillEntry[] = [];
    const read = normalizeToolName(tool) === 'read';
    if (!read && !isSkillTool(tool)) return entries;
    for (const activity of activities) {
        if (activity.part.type !== 'tool') continue;
        if (read) {
            const path = getToolFilePath(activity);
            const name = path?.match(/(?:^|[\\/])skills[\\/]([^\\/]+)[\\/]SKILL\.md$/i)?.[1];
            if (!name || !path || !isSkillFilePath(path)) return [];
            if (!entries.some((entry) => entry.path === path)) entries.push({ name, path, offset: getToolReadOffset(activity) });
            continue;
        }
        const { state } = activity.part;
        const metadata = 'metadata' in state ? state.metadata : undefined;
        const id = nonBlank(optionalString.safeParse(state.input.id).data);
        const label = nonBlank(optionalString.safeParse(metadata?.name).data)
            ?? nonBlank(optionalString.safeParse(state.input.name).data);
        const skill = (id ? skills?.get(id) : undefined) ?? (label ? skills?.get(label) : undefined);
        const name = label ?? skill?.name ?? id;
        if (!name) continue;
        const directory = skill?.path || nonBlank(optionalString.safeParse(metadata?.directory).data)
            || nonBlank(optionalString.safeParse(metadata?.dir).data);
        const path = directory && isSkillFilePath(directory) ? resolveSkillFilePath(directory) : undefined;
        if (!entries.some((entry) => entry.name === name && entry.path === path)) {
            entries.push({ name, path, settings: skill?.name });
        }
    }
    return entries;
}

const SHORT_DESCRIPTION_MAX = 50;

export const getToolShortDescription = (activity: TurnActivityRecord): string | null => {
    if (activity.part.type !== 'tool') return null;
    const { tool, state } = activity.part;
    const described = toolDescription(tool, state.input, 'metadata' in state ? state.metadata : undefined);
    if (described?.kind === 'text') {
        return described.value.length > SHORT_DESCRIPTION_MAX
            ? `${described.value.slice(0, SHORT_DESCRIPTION_MAX)}...`
            : described.value;
    }
    const path = getToolFilePath(activity);
    return path === null ? null : path.slice(path.lastIndexOf('/') + 1);
};

export const openStaticToolFile = (
    currentDirectory: string,
    runtime: RuntimeAPIs | null,
    mobileActions: MobileAppActions | null,
    filePath: string,
    offset?: number,
): void => {
    const absolutePath = toAbsoluteFilePath(currentDirectory, filePath);
    if (!absolutePath) return;
    if (runtime?.editor) {
        void runtime.editor.openFile(absolutePath, offset);
        return;
    }
    const uiStore = useUIStore.getState();
    const fileDirectory = getDirectoryForFilePath(currentDirectory, absolutePath);
    const contextDirectory = mobileActions || !isFilePathWithinDirectory(absolutePath, currentDirectory)
        ? currentDirectory || fileDirectory
        : fileDirectory;
    if (offset && Number.isFinite(offset)) {
        uiStore.openContextFileAtLine(contextDirectory, absolutePath, Math.max(1, Math.trunc(offset)), 1);
    } else {
        uiStore.openContextFile(contextDirectory, absolutePath);
    }
    mobileActions?.openFiles();
};

export const openStaticToolImage = (currentDirectory: string, filePath: string): void => {
    const absolutePath = toAbsoluteFilePath(currentDirectory, filePath);
    if (!absolutePath) return;
    const contextDirectory = isFilePathWithinDirectory(absolutePath, currentDirectory)
        ? getDirectoryForFilePath(currentDirectory, absolutePath)
        : currentDirectory || getDirectoryForFilePath(currentDirectory, absolutePath);
    useUIStore.getState().openContextFile(contextDirectory, absolutePath, { expanded: true });
};
