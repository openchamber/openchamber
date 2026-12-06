import { describe, expect, test } from 'bun:test';
import type { SatelliteProject } from '@/lib/locations/nodes-api';
import { satelliteSummaryOf, signInHostOf } from './satellite-readiness';

const NOW = Date.parse('2026-12-06T12:00:00Z');
const project = (state: SatelliteProject['state'], fetchedAt: string | null = '2026-12-06T11:30:00Z'): SatelliteProject => ({
  identity: `github.com/acme/${state}`, files: [], state, directory: null, fetchedAt, error: null,
});

describe('a machine counts as ready for its projects', () => {
  test('only when every bound project is ready and was fetched within the last hour', () => {
    expect(satelliteSummaryOf([], NOW)).toBeNull();
    expect(satelliteSummaryOf([project('ready'), project('ready', '2026-12-06T11:01:00Z')], NOW)).toBe('ready');
    expect(satelliteSummaryOf([project('ready'), project('ready', '2026-12-06T10:59:00Z')], NOW)).toBe('stale');
    expect(satelliteSummaryOf([project('ready'), project('cloning', null)], NOW)).toBe('cloning');
    expect(satelliteSummaryOf([project('ready'), project('unknown', null)], NOW)).toBe('cloning');
    expect(satelliteSummaryOf([project('failed'), project('needs_sign_in', null)], NOW)).toBe('needs_sign_in');
    expect(satelliteSummaryOf([project('ready'), project('failed')], NOW)).toBe('failed');
    expect(satelliteSummaryOf([project('ready'), project('sending_files')], NOW)).toBe('sending_files');
    expect(satelliteSummaryOf([project('ready'), project('files_refused')], NOW)).toBe('files_refused');
    expect(satelliteSummaryOf([project('ready'), project('removing')], NOW)).toBe('removing');
  });

  test('names the git host to sign in to', () => {
    expect(signInHostOf('github.com/acme/app')).toBe('github.com');
    expect(signInHostOf('git.example.com:2222/team/app')).toBe('git.example.com:2222');
  });
});
