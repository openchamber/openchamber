import type {
  Walkthrough,
  WalkthroughChapter,
  WalkthroughHunk,
  WalkthroughResult,
  WalkthroughStop,
} from './types';


export interface WalkthroughStopView {
  stop: WalkthroughStop;
  position: number;
  hunks: WalkthroughHunk[];
  missingHunkIds: string[];
  isStale: boolean;
}

export interface WalkthroughView {
  walkthrough: Walkthrough;
  hunksById: ReadonlyMap<string, WalkthroughHunk>;
  stops: WalkthroughStopView[];
  chapters: Array<{ chapter: WalkthroughChapter; stops: WalkthroughStopView[] }>;
  uncoveredHunks: WalkthroughHunk[];
  staleStopCount: number;
  isStale: boolean;
  routineNotes?: ReadonlyMap<string, string>;
}

export const hasReadableName = (hunk: WalkthroughHunk) => hunk.fileKey === undefined || hunk.path !== `"${hunk.fileKey}"`;

export const walkthroughFileIdentity = (hunk: WalkthroughHunk): string =>
  hasReadableName(hunk) ? hunk.path : `raw\0${hunk.fileKey}`;

const pathOwners = (hunks: readonly WalkthroughHunk[]) => {
  const owners = new Map<string, Set<string>>();
  for (const hunk of hunks) {
    for (const spelling of [hunk.path, hunk.fileKey, hunk.oldPath, hunk.legacyPath]) {
      if (!spelling) continue;
      const matches = owners.get(spelling) ?? new Set<string>();
      matches.add(walkthroughFileIdentity(hunk));
      owners.set(spelling, matches);
    }
  }
  return owners;
};

export const walkthroughLegacyPaths = (hunks: readonly WalkthroughHunk[]) => {
  const owners = pathOwners(hunks);
  return new Map(hunks.flatMap((hunk) => (
    hunk.legacyPath && hasReadableName(hunk) && !hunk.oldPath
      && owners.get(hunk.legacyPath)?.size === 1 && owners.get(hunk.path)?.size === 1
      ? [[hunk.legacyPath, hunk.path] as const] : []
  )));
};

export const buildWalkthroughView = (result: WalkthroughResult | null): WalkthroughView | null => {
  if (!result?.walkthrough) return null;

  const index = new Map(result.hunks.map((hunk) => [hunk.id, hunk]));
  const covered = new Set<string>();
  const stops: WalkthroughStopView[] = [];
  const chapters: WalkthroughView['chapters'] = [];

  for (const chapter of result.walkthrough.chapters) {
    const chapterStops: WalkthroughStopView[] = [];

    for (const stop of chapter.stops) {
      const hunks: WalkthroughHunk[] = [];
      const missingHunkIds: string[] = [];

      for (const id of stop.hunkIds) {
        const hunk = index.get(id);
        if (hunk) {
          hunks.push(hunk);
          covered.add(id);
        } else {
          missingHunkIds.push(id);
        }
      }

      const view: WalkthroughStopView = {
        stop,
        position: stops.length + 1,
        hunks,
        missingHunkIds,
        isStale: missingHunkIds.length > 0,
      };
      stops.push(view);
      chapterStops.push(view);
    }

    chapters.push({ chapter, stops: chapterStops });
  }

  const owners = pathOwners(result.hunks);
  const legacyPaths = result.source.kind === 'commit' ? walkthroughLegacyPaths(result.hunks) : new Map<string, string>();
  const routineNotes = new Map<string, string>();
  for (const note of result.walkthrough.routine ?? []) {
    const path = legacyPaths.get(note.path) ?? (!note.path.includes('\\') ? note.path : undefined);
    if (path && owners.get(path)?.size === 1 && owners.get(path)?.has(path)) routineNotes.set(path, note.note);
  }
  return {
    walkthrough: result.walkthrough,
    hunksById: index,
    routineNotes,
    stops,
    chapters,
    uncoveredHunks: result.hunks.filter((hunk) => !covered.has(hunk.id)),
    staleStopCount: stops.filter((stop) => stop.isStale).length,
    isStale: stops.some((stop) => stop.isStale),
  };
};

export const summarizeHunkFiles = (
  hunks: WalkthroughHunk[]
): Array<{ path: string; added: number; deleted: number }> => {
  const byPath = new Map<string, { path: string; added: number; deleted: number }>();
  for (const hunk of hunks) {
    const existing = byPath.get(walkthroughFileIdentity(hunk));
    if (existing) {
      existing.added += hunk.added;
      existing.deleted += hunk.deleted;
      continue;
    }
    byPath.set(walkthroughFileIdentity(hunk), { path: hunk.path, added: hunk.added, deleted: hunk.deleted });
  }
  return [...byPath.values()];
};

const patchHeader = (patch: string): string => {
  const end = patch.indexOf('\n@@');
  return end === -1 ? patch : patch.slice(0, end);
};

export const groupHunksByFile = (
  hunks: WalkthroughHunk[]
): Array<{ path: string; identity: string; hunks: WalkthroughHunk[] }> => {
  const runs: Array<{ path: string; identity: string; hunks: WalkthroughHunk[] }> = [];
  for (const hunk of hunks) {
    const identity = walkthroughFileIdentity(hunk);
    const last = runs.at(-1);
    const previous = last?.hunks.at(-1);
    if (last && previous && last.identity === identity && previous.scope === hunk.scope && patchHeader(previous.patch) === patchHeader(hunk.patch)) {
      last.hunks.push(hunk);
      continue;
    }
    runs.push({ path: hunk.path, identity, hunks: [hunk] });
  }
  return runs;
};

export const mergeRunPatch = (hunks: WalkthroughHunk[]): string => {
  if (hunks.length === 0) return '';
  if (hunks.length === 1) return hunks[0].patch;

  const first = hunks[0].patch;
  const headerEnd = first.indexOf('\n@@');
  if (headerEnd === -1) return first;

  const header = first.slice(0, headerEnd);
  const bodies = hunks.map((hunk) => {
    const start = hunk.patch.indexOf('\n@@');
    return start === -1 ? '' : hunk.patch.slice(start + 1);
  });

  return `${header}\n${bodies.join('')}`;
};
