import { expect, test } from 'bun:test';
import { canReplayTour, tourSteps } from './tour';

test('About offers replay only in the main window with a known policy', () => {
  const main = { known: true, native: false, hostedMobile: false, vscode: false, detached: false };
  expect(canReplayTour(main)).toBe(true);
  expect(canReplayTour({ ...main, known: false })).toBe(false);
  expect(canReplayTour({ ...main, native: true })).toBe(false);
  expect(canReplayTour({ ...main, hostedMobile: true })).toBe(false);
  expect(canReplayTour({ ...main, vscode: true })).toBe(false);
  expect(canReplayTour({ ...main, detached: true })).toBe(false);
});

test('the tour follows provider, catalog and device restrictions independently', () => {
  expect(tourSteps(false, true, true)).toEqual(['welcome', 'models', 'leads', 'pages', 'devices', 'project']);
  expect(tourSteps(true, false, false)).toEqual(['welcome', 'leads', 'project']);
  expect(tourSteps(true, true, false)).toEqual(['welcome', 'leads', 'devices', 'project']);
  expect(tourSteps(true, false, true)).toEqual(['welcome', 'leads', 'devices', 'project']);
  expect(tourSteps(false, false, false)).toEqual(['welcome', 'models', 'leads', 'pages', 'project']);
});
