import type { SatelliteProject } from '@/lib/locations/nodes-api';

export const SATELLITE_READY_MAX_AGE_MS = 60 * 60_000;

export type SatelliteSummary = 'ready' | 'needs_sign_in' | 'failed' | 'stale' | 'cloning' | 'files_refused' | 'sending_files' | 'removing';

export const isSatelliteFresh = (project: Pick<SatelliteProject, 'state' | 'fetchedAt'>, now: number) => project.state === 'ready'
  && project.fetchedAt !== null && now - Date.parse(project.fetchedAt) < SATELLITE_READY_MAX_AGE_MS;

export function satelliteSummaryOf(projects: readonly SatelliteProject[], now: number): SatelliteSummary | null {
  if (projects.length === 0) return null;
  if (projects.every((project) => isSatelliteFresh(project, now))) return 'ready';
  if (projects.some((project) => project.state === 'needs_sign_in')) return 'needs_sign_in';
  if (projects.some((project) => project.state === 'failed')) return 'failed';
  if (projects.some((project) => project.state === 'files_refused')) return 'files_refused';
  if (projects.some((project) => project.state === 'removing')) return 'removing';
  if (projects.some((project) => project.state === 'sending_files')) return 'sending_files';
  if (projects.some((project) => project.state === 'cloning' || project.state === 'unknown')) return 'cloning';
  return 'stale';
}

export const signInHostOf = (identity: string) => identity.split('/')[0] ?? identity;

export const satelliteTone = {
  ready: 'bg-[var(--status-success-background)] text-[var(--status-success-text)]',
  stale: 'bg-[var(--status-warning-background)] text-[var(--status-warning-text)]',
  cloning: 'bg-[var(--status-info-background)] text-[var(--status-info-text)]',
  unknown: 'bg-[var(--status-info-background)] text-[var(--status-info-text)]',
  needs_sign_in: 'bg-[var(--status-warning-background)] text-[var(--status-warning-text)]',
  failed: 'bg-[var(--status-error-background)] text-[var(--status-error-text)]',
  files_refused: 'bg-[var(--status-error-background)] text-[var(--status-error-text)]',
  sending_files: 'bg-[var(--status-info-background)] text-[var(--status-info-text)]',
  removing: 'bg-[var(--status-info-background)] text-[var(--status-info-text)]',
} as const;
