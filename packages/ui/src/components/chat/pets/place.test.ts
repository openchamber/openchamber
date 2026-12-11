import { describe, expect, test } from 'bun:test';

import { clampPetOrigin, defaultPetOrigin } from './place';

describe('pet placement', () => {
  test('a default pet sits on the inline end, above the composer, and stacks upward', () => {
    expect(defaultPetOrigin({ width: 800, height: 600 }, 72, 0, false)).toEqual({ x: 712, y: 432 });
    expect(defaultPetOrigin({ width: 800, height: 600 }, 72, 1, false)).toEqual({ x: 712, y: 352 });
    expect(defaultPetOrigin({ width: 800, height: 600 }, 72, 0, true)).toEqual({ x: 16, y: 432 });
  });

  test('a drag cannot leave the chat column', () => {
    expect(clampPetOrigin({ x: -20, y: 900 }, { width: 400, height: 300 }, 72)).toEqual({ x: 0, y: 228 });
    expect(clampPetOrigin({ x: 12, y: 12 }, { width: 40, height: 40 }, 72)).toEqual({ x: 0, y: 0 });
  });
});
