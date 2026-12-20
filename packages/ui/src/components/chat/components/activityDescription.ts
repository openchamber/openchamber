import type { I18nKey, useI18n } from '@/lib/i18n';
import type { Part } from '@/lib/opencode/model';
import { isFileChangeTool } from '@/lib/opencode/tools';
import { countActivityGroup } from '../lib/turns/activityGroups';
import { summarizeLiveActivity, type LiveActivitySummary } from '../lib/turns/liveActivitySummary';
import type { ChatMessageEntry } from '../lib/turns/types';

export type ActivityKind = 'edit' | 'run' | 'explore' | 'other';

const pendingFileCount = (parts: readonly Part[], changed: readonly { path: string }[]): number => {
    const targets = new Set<string>();
    for (const part of parts) {
        if (part.type !== 'tool' || !isFileChangeTool(part.tool) || part.state.status === 'completed' || part.state.status === 'error') continue;
        const input = part.state.input;
        const path = [input.filePath, input.path, input.file_path].find((value) => typeof value === 'string');
        if (typeof path !== 'string') targets.add(part.id);
        else if (!changed.some((file) => file.path.endsWith(path) || path.endsWith(file.path))) targets.add(path);
    }
    return targets.size;
};

export type ActivityPhraseId = 'commands' | 'subagents' | 'explored' | 'researched' | 'steps';

export type ActivityPhrase = { id: ActivityPhraseId; key: I18nKey; count: number | null; text: string };

export interface ActivityDescription {
    files: number;
    countsComplete: boolean;
    phrases: ActivityPhrase[];
    summary: LiveActivitySummary;
    kind: ActivityKind;
}

type Translate = ReturnType<typeof useI18n>['t'];

const describe = (counts: ReturnType<typeof countActivityGroup>, summary: LiveActivitySummary, parts: readonly Part[], t: Translate): ActivityDescription => {
    const pending = pendingFileCount(parts, summary.changedFiles);
    const files = summary.files + pending;
    const phrases: ActivityPhrase[] = [];
    const add = (id: ActivityPhraseId, key: I18nKey, count: number | null) => {
        phrases.push({ id, key, count, text: count === null ? t(key) : t(key, { count }) });
    };
    if (counts.commands > 0) add('commands', counts.commands === 1 ? 'chat.liveActivity.ranCommand' : 'chat.liveActivity.ranCommands', counts.commands);
    if (counts.subagents > 0) add('subagents', counts.subagents === 1 ? 'chat.liveActivity.usedSubagent' : 'chat.liveActivity.usedSubagents', counts.subagents);
    if (counts.explored) add('explored', 'chat.liveActivity.explored', null);
    if (counts.searchedWeb) add('researched', 'chat.liveActivity.researched', null);
    const calls = parts.filter((part) => part.type === 'tool').length;
    if (phrases.length === 0 && calls > 0 && files === 0) add('steps', calls === 1 ? 'chat.activityGroup.step' : 'chat.activityGroup.steps', calls);
    let kind: ActivityKind = 'other';
    if (files > 0) kind = 'edit';
    else if (counts.commands > 0) kind = 'run';
    else if (counts.explored || counts.searchedWeb) kind = 'explore';
    return { files, countsComplete: pending === 0 && summary.hasCompleteDiff, phrases, summary, kind };
};

export const activityDescription = (messages: readonly ChatMessageEntry[], parts: readonly Part[], t: Translate): ActivityDescription => (
    describe(countActivityGroup(parts), summarizeLiveActivity(messages), parts, t)
);

export const isActivityDescribed = ({ files, phrases }: ActivityDescription): boolean => files > 0 || phrases.length > 0;
