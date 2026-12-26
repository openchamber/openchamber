import React from 'react';
import { cancelWhenLayoutSettled, runWhenLayoutSettled, whenLayoutSettled } from '@/lib/layoutAnimation';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { onIdle } from '@/lib/timing/onIdle';
import { getLanguageFromExtension } from '@/lib/toolHelpers';
import { createTextDiffDataFromPatch } from '@/components/views/diffView/diffData';
import type { DiffData } from '@/components/views/diffView/types';

/** A longer file keeps the colors of its patch until its hidden lines are expanded. */
const WHOLE_FILE_COLOR_LINES = 5_000;
const WHOLE_FILE_COLOR_CHARS = 500_000;
const KEPT_READS = 20;
const IDLE_TIMEOUT_MS = 2_000;
const IDLE_BUDGET_MS = 8;

export type ReadPatch = (contextLines: number) => Promise<string>;

const reads = new Map<string, Promise<DiffData | null>>();
let lastRead: Promise<unknown> = Promise.resolve();

const versionHeader = (patch: string): string | null => {
    const hunk = patch.search(/^@@\s/m);
    const header = hunk < 0 ? '' : patch.slice(0, hunk);
    return /^index [a-f0-9]+\.\.[a-f0-9]+/m.test(header) ? header : null;
};

const colorsDependOnHiddenLines = (filePath: string, { contextMode, patch, fileDiff }: DiffData): boolean => {
    if (contextMode !== 'patch' || !patch || !fileDiff?.isPartial) return false;
    if ((getLanguageFromExtension(filePath) ?? 'text') === 'text') return false;
    const [first] = fileDiff.hunks;
    const last = fileDiff.hunks.at(-1);
    if (!first || !last) return false;
    if (Math.max(last.additionStart + last.additionCount, last.deletionStart + last.deletionCount) > WHOLE_FILE_COLOR_LINES) return false;
    return fileDiff.hunks.length > 1 || first.additionStart > 1 || first.deletionStart > 1;
};

const readWholeFile = (key: string, filePath: string, header: string, readPatch: ReadPatch): Promise<DiffData | null> => {
    const known = reads.get(key);
    if (known) {
        reads.delete(key);
        reads.set(key, known);
        return known;
    }
    const patchRead = lastRead.then(() => readPatch(WHOLE_FILE_COLOR_LINES));
    lastRead = patchRead.catch(() => undefined);
    const read = patchRead.then(async (patch) => {
        await whenLayoutSettled();
        if (patch.length > WHOLE_FILE_COLOR_CHARS || versionHeader(patch) !== header) return null;
        const whole = createTextDiffDataFromPatch(filePath, patch, 'full');
        const { fileDiff } = whole;
        if (!fileDiff || fileDiff.isPartial) return null;
        return Math.max(fileDiff.additionLines.length, fileDiff.deletionLines.length) > WHOLE_FILE_COLOR_LINES ? null : whole;
    });
    reads.set(key, read);
    read.catch(() => { if (reads.get(key) === read) reads.delete(key); });
    const [oldest] = reads.keys();
    if (reads.size > KEPT_READS && oldest !== undefined) reads.delete(oldest);
    return read;
};

/**
 * A patch with 3 lines of context can start inside a docstring or a comment, and
 * the highlighter then takes the closing marker for an opening one. Returns the
 * same diff backed by the whole file once it is read, or `shown` until then.
 */
export function useWholeFileColors({ scope, filePath, shown, readPatch }: {
    scope: string;
    filePath: string;
    shown: DiffData | null;
    readPatch: ReadPatch | null;
}): DiffData | null {
    const [whole, setWhole] = React.useState<{ source: DiffData; data: DiffData } | null>(null);
    const wholeData = whole !== null && whole.source === shown ? whole.data : null;
    const isColored = wholeData !== null;

    React.useEffect(() => {
        if (!shown || !readPatch || isColored || !colorsDependOnHiddenLines(filePath, shown)) return;
        const header = versionHeader(shown.patch ?? '');
        if (!header) return;
        let cancelled = false;
        let cancelIdle = () => {};
        const readInIdleTime = () => {
            cancelIdle = onIdle(() => {
                readWholeFile(JSON.stringify([getRuntimeKey(), scope, header]), filePath, header, readPatch).then((data) => {
                    if (!cancelled && data) setWhole({ source: shown, data });
                }).catch((error) => console.warn('Failed to read the whole file for diff colors', error));
            }, IDLE_TIMEOUT_MS, IDLE_BUDGET_MS);
        };
        runWhenLayoutSettled(readInIdleTime);
        return () => {
            cancelled = true;
            cancelWhenLayoutSettled(readInIdleTime);
            cancelIdle();
        };
    }, [filePath, isColored, readPatch, scope, shown]);

    return wholeData ?? shown;
}
