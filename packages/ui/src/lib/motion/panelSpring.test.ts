import { describe, expect, test } from 'bun:test';
import { createFrameLoop, panelOpacity, PanelSpring, panelSpringDuration } from './panelSpring';

describe('panelSpring', () => {
  test('scales duration with sqrt(width/480) clamped to [0.13, 0.23]', () => {
    expect(panelSpringDuration(480)).toBeCloseTo(0.23, 5);
    expect(panelSpringDuration(640)).toBe(0.23);
    expect(panelSpringDuration(100)).toBe(0.13);
    expect(panelSpringDuration(240)).toBeCloseTo(0.23 * Math.sqrt(0.5), 5);
  });

  test('keeps content opaque for 85% of travel and fades in final 15%', () => {
    expect(panelOpacity(0)).toBe('');
    expect(panelOpacity(0.5)).toBe('1');
    expect(panelOpacity(0.85)).toBe('1');
    expect(Number(panelOpacity(0.925))).toBeCloseTo(0.5, 5);
    expect(panelOpacity(1)).toBe('0');
  });

  test('critically damped spring converges monotonically without overshoot and preserves velocity on retarget', () => {
    const spring = new PanelSpring(100, 0.3, 0);
    spring.set(0);
    let prev = 100;
    let frames = 0;
    while (!spring.resting && frames < 120) {
      const value = spring.step(1 / 60);
      expect(value).toBeLessThanOrEqual(prev);
      expect(value).toBeGreaterThanOrEqual(0);
      prev = value;
      frames += 1;
    }
    expect(spring.resting).toBe(true);
    expect(spring.value).toBe(0);
    expect(frames).toBeGreaterThan(15);
    expect(frames).toBeLessThan(60);

    // Mid-flight retarget keeps velocity continuous.
    spring.set(100);
    for (let i = 0; i < 6; i += 1) spring.step(1 / 60);
    const midValue = spring.value;
    const midVelocity = spring.velocity;
    expect(midVelocity).toBeGreaterThan(0);
    spring.set(0);
    expect(spring.value).toBe(midValue);
    expect(spring.velocity).toBe(midVelocity);
  });

  test('frame loop runs reads before writes and stops when idle', () => {
    const queue: Array<(time: number) => void> = [];
    const loop = createFrameLoop((cb) => {
      queue.push(cb);
      return () => {};
    });
    const order: string[] = [];
    let steps = 0;
    loop.addMeasured(
      () => order.push('read'),
      () => {
        order.push('write');
        steps += 1;
        return steps < 2;
      },
    );
    expect(queue.length).toBe(1);
    queue.shift()!(16);
    expect(order).toEqual(['read', 'write']);
    expect(queue.length).toBe(1);
    queue.shift()!(32);
    expect(order).toEqual(['read', 'write', 'read', 'write']);
    expect(queue.length).toBe(0);
  });
});
