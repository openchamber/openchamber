import { expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { machineSessionEvidenceOf } from './useMachineSessionEvidence';

// SAFETY: the evidence only passes the records through.
const record = (id: string) => ({ id }) as Session;

test('every reader of the same session lists gets the same evidence, so machine tabs share one project resolver', () => {
  const active = [record('a')];
  const archived = [record('b')];
  const evidence = machineSessionEvidenceOf(active, archived);
  expect(evidence.map((entry) => entry.id)).toEqual(['a', 'b']);
  expect(machineSessionEvidenceOf(active, archived)).toBe(evidence);
  expect(machineSessionEvidenceOf([...active], archived)).not.toBe(evidence);
  expect(machineSessionEvidenceOf(active, [])).toBe(active);
});
