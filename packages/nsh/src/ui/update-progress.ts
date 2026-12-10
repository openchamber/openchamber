export type UpdateProgress = { downloaded: number; total?: number };

export function updateProgressPercent(progress: UpdateProgress | null | undefined): number {
  if (!progress?.total) return 0;
  const percent = Math.round((progress.downloaded / progress.total) * 100);
  return Math.min(100, Math.max(0, percent));
}
