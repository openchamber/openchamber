import { z } from 'zod';
import type { MobileAppActions } from '@/apps/mobileAppContext';
import type { RuntimeAPIs } from '@/lib/api/types';
import type { useI18n } from '@/lib/i18n';
import { resolveEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { pathOnUpstreamOf, routesToUpstream, upstreamKeyOf } from '@/lib/locations/location';
import { getDirectoryForFilePath, isFilePathWithinDirectory, toAbsoluteFilePath } from '@/lib/path-utils';
import { getToolMetadata } from '@/lib/toolHelpers';
import { isSkillTool, normalizeToolName, toolDescription } from '@/lib/opencode/tools';
import { normalizeContextPanelDirectoryKey, useUIStore } from '@/stores/useUIStore';
import type { TurnActivityRecord } from '../../lib/turns/types';
import { isSkillFilePath, parseSkillCall, resolveSkillFilePath } from '../../work-status/loadedSkills';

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

export type ToolSkill = { name: string; id: string; path: string };

export type SkillEntry = { name: string; path?: string; settings?: string; offset?: number };

export const getStaticToolTitle = (tool: string, skills: readonly SkillEntry[], t: ReturnType<typeof useI18n>['t']): string =>
    skills.length && normalizeToolName(tool) === 'read' ? t('chat.tool.readSkill') : getToolMetadata(tool).displayName;

export function getToolSkillEntries(
    tool: string,
    activities: readonly TurnActivityRecord[],
    skills: readonly ToolSkill[] | undefined,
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
        const { id, name: label, directory, inputPath } = parseSkillCall(state.input, metadata);
        const skill = (id ? skills?.find((entry) => entry.id === id) : undefined)
            ?? (label ? skills?.find((entry) => entry.name === label) : undefined);
        const name = label ?? skill?.name ?? id;
        if (!name) continue;
        const path = resolveSkillFilePath(skill?.path?.trim() || directory || inputPath);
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
    const absolutePath = pathOnUpstreamOf(currentDirectory, toAbsoluteFilePath(currentDirectory, filePath));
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
    const visible = mobileActions ? '' : normalizeContextPanelDirectoryKey(resolveEffectiveDirectory() ?? '');
    const source = normalizeContextPanelDirectoryKey(contextDirectory);
    const pinned = visible && visible !== source && uiStore.contextPanelByDirectory[visible]?.tabs.some(
        (tab) => tab.mode === 'chat' && tab.targetDirectory === source,
    );
    if (pinned && !routesToUpstream(absolutePath, upstreamKeyOf(contextDirectory))) return;
    const panel = pinned ? visible : contextDirectory;
    const options = pinned ? { targetDirectory: contextDirectory } : undefined;
    if (offset && Number.isFinite(offset)) {
        uiStore.openContextFileAtLine(panel, absolutePath, Math.max(1, Math.trunc(offset)), 1, options);
    } else {
        uiStore.openContextFile(panel, absolutePath, options);
    }
    mobileActions?.openFiles();
};

export const openStaticToolImage = (currentDirectory: string, filePath: string): void => {
    const absolutePath = pathOnUpstreamOf(currentDirectory, toAbsoluteFilePath(currentDirectory, filePath));
    if (!absolutePath) return;
    const contextDirectory = isFilePathWithinDirectory(absolutePath, currentDirectory)
        ? getDirectoryForFilePath(currentDirectory, absolutePath)
        : currentDirectory || getDirectoryForFilePath(currentDirectory, absolutePath);
    useUIStore.getState().openContextFile(contextDirectory, absolutePath, { expanded: true });
};
