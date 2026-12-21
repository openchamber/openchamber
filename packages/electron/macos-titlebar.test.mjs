import { expect, test } from 'bun:test';
import { macTrafficLightPositionForHeader } from './macos-titlebar.mjs';

test('macOS traffic lights follow the scaled titlebar height', () => {
  expect(macTrafficLightPositionForHeader(40, 26)).toEqual({ x: 14, y: 13 });
  expect(macTrafficLightPositionForHeader(60, 26)).toEqual({ x: 14, y: 23 });
  expect(macTrafficLightPositionForHeader(56, 15)).toEqual({ x: 16, y: 17 });
  expect(macTrafficLightPositionForHeader(84, 15)).toEqual({ x: 16, y: 31 });
  expect(macTrafficLightPositionForHeader(40, 25)).toEqual({ x: 16, y: 17 });
});
