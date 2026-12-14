import { signal } from "nsh";

import type { Session } from "@/lib/opencode/model";
import { formatDirectoryName } from "@/lib/directoryDisplay";
import { normalizePath } from "@/lib/pathNormalization";

import { t } from "../../lib/i18n";
import type { ArchiveBucket, ArchiveViewProps } from "../../ui/archive-view";

export type ArchiveData = Pick<ArchiveViewProps, "sessions" | "buckets" | "labelOf" | "parentTitles" | "sessionsStatus">;

type ArchiveProject = { id: string; normalizedPath: string; label?: string };
type Owner = { projectRoot: string };

export type ArchiveDataInput = {
  archived: readonly Session[];
  active: readonly Session[];
  projects: readonly ArchiveProject[];
  ownerOf: (sessionId: string) => Owner | undefined;
  admitted: (session: Session) => boolean;
  homeDirectory: string | null;
  loaded: boolean;
};

const OTHER_BUCKET_KEY = "\u0000other";
const BUCKET_ORDER = { project: 0, space: 1, other: 2 } as const;

export const archiveData = signal<ArchiveData>({ sessionsStatus: "loading" });

const archivedAt = (session: Session): number => session.time?.archived ?? session.time?.updated ?? 0;

export function buildArchiveData(input: ArchiveDataInput): ArchiveData {
  const sessions = input.archived.filter(input.admitted).sort((left, right) => archivedAt(right) - archivedAt(left));
  const byKey = new Map<string, ArchiveBucket>();
  const bucketFor = (key: string, create: () => Omit<ArchiveBucket, "sessions">): ArchiveBucket => {
    const existing = byKey.get(key);
    if (existing) return existing;
    const bucket = { ...create(), sessions: [] };
    byKey.set(key, bucket);
    return bucket;
  };
  for (const session of sessions) {
    const root = normalizePath(input.ownerOf(session.id)?.projectRoot ?? null);
    if (root) {
      const project = input.projects.find((entry) => entry.normalizedPath === root);
      bucketFor(root, () => ({
        key: root,
        kind: "project",
        label: project?.label?.trim() || root.split("/").filter(Boolean).pop() || root,
        directory: root,
        projectId: project?.id,
      })).sessions.push(session);
      continue;
    }
    bucketFor(OTHER_BUCKET_KEY, () => ({ key: OTHER_BUCKET_KEY, kind: "other", label: t("sessions.archivePage.other"), directory: "" })).sessions.push(session);
  }
  const buckets = [...byKey.values()].sort((left, right) => BUCKET_ORDER[left.kind] - BUCKET_ORDER[right.kind] || left.label.localeCompare(right.label));
  const parentTitles = new Map<string, string>();
  for (const session of [...input.active, ...input.archived]) if (session.title) parentTitles.set(session.id, session.title);
  const home = input.homeDirectory;
  return {
    sessions,
    buckets,
    parentTitles,
    sessionsStatus: input.loaded ? "ready" : "loading",
    labelOf: (directory: string) => (directory ? formatDirectoryName(directory, home) || directory : t("sessions.archivePage.otherProjects")),
  };
}
