import { z } from 'zod';
import type { MobileAppActions } from '@/apps/mobileAppContext';
import type { RuntimeAPIs } from '@/lib/api/types';
import { isFileMissingError } from '@/lib/api/files-errors';
import { getDirectoryForFilePath, isFilePathWithinDirectory, normalizeFilePath, toAbsoluteFilePath } from '@/lib/path-utils';
import { toolDescription } from '@/lib/opencode/tools';
import { useUIStore } from '@/stores/useUIStore';
import type { TurnActivityRecord } from '../../lib/turns/types';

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

export const getToolSkillMetadata = (activity: TurnActivityRecord) => {
    const part = activity.part;
    const metadata = part.type === 'tool' && 'metadata' in part.state ? part.state.metadata : undefined;
    const directory = nonBlank(optionalString.safeParse(metadata?.directory).data)
        ?? nonBlank(optionalString.safeParse(metadata?.dir).data);
    return { directory, name: nonBlank(optionalString.safeParse(metadata?.name).data) };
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

export const resolveSkillFilePath = (skillPathOrDir: string): string => {
    const path = normalizeFilePath(skillPathOrDir);
    return path && !path.toLowerCase().endsWith('/skill.md') ? `${path}/SKILL.md` : path;
};

const SHORT_DESCRIPTION_MAX = 50;
let latestStaticToolOpen = 0;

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

export const openStaticToolFile = async (
    currentDirectory: string,
    runtime: RuntimeAPIs | null,
    mobileActions: MobileAppActions | null,
    filePath: string,
    offset?: number,
): Promise<void> => {
    const absolutePath = toAbsoluteFilePath(currentDirectory, filePath);
    if (!absolutePath) return;
    const request = ++latestStaticToolOpen;
    const allowOutsideWorkspace = Boolean(currentDirectory && !isFilePathWithinDirectory(absolutePath, currentDirectory));
    let isDirectory = false;
    if (runtime?.files.statFile) {
        try {
            const stat = await runtime.files.statFile(absolutePath, { directory: currentDirectory || undefined, allowOutsideWorkspace });
            isDirectory = stat.isFile === false;
        } catch (error) {
            const message = error instanceof Error ? error.message
                : z.object({ message: z.string() }).safeParse(error).data?.message ?? optionalString.safeParse(error).data;
            isDirectory = message === 'Specified path is not a file' || Boolean(message?.includes('EISDIR'));
            if (!isDirectory && !isFileMissingError(error)) {
                console.warn('Could not determine the static tool target type');
            }
        }
    }
    if (request !== latestStaticToolOpen) return;
    if (isDirectory) {
        if (runtime?.editor?.revealDirectory) {
            await runtime.editor.revealDirectory(absolutePath);
        } else {
            useUIStore.getState().openContextDirectory(currentDirectory || getDirectoryForFilePath(currentDirectory, absolutePath), absolutePath, { mobile: Boolean(mobileActions) });
        }
        mobileActions?.openFiles();
        return;
    }
    if (runtime?.editor) {
        await runtime.editor.openFile(absolutePath, offset);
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
