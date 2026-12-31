import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { installDom, type TestDom } from '@/components/chat/engine/native/testing/dom';
import { createComposerMorphController, type ComposerMorphController } from '../mobileComposerMorph';

const BOX_BOTTOM = 800;
const ICONS_HEIGHT = 32;
const CLOSED = { height: 48, belowIcons: 8 };
const OPEN = { height: 132, belowIcons: 44 };

type BoxSize = { height: number; belowIcons: number | null };
type Glide = { element: HTMLElement; keyframes: Keyframe[] };
type StyleValue = Keyframe[string];

let dom: TestDom;
let host: HTMLElement;
let controller: ComposerMorphController;
let running: Set<Glide>;
let progress: number;

const pixels = (value: StyleValue): number => Number(/(-?[\d.]+)px\)?$/.exec(String(value ?? ''))?.[1] ?? 0);
const shownStyle = (element: HTMLElement, property: 'translate' | 'transform'): StyleValue => {
  const glide = [...running].find((candidate) => candidate.element === element && property in candidate.keyframes[0]);
  return glide ? glide.keyframes[Math.round(progress * (glide.keyframes.length - 1))][property] : element.style[property];
};
const shift = (element: HTMLElement | null): number => (
  element ? pixels(shownStyle(element, 'translate')) + pixels(shownStyle(element, 'transform')) + shift(element.parentElement) : 0
);

const element = (below: number, height: number, marker?: string, children: HTMLElement[] = []): HTMLElement => {
  const created = document.createElement('div');
  if (marker) created.setAttribute(marker, 'true');
  created.append(...children);
  created.getBoundingClientRect = () => new DOMRect(0, BOX_BOTTOM - below - height + shift(created), 360, height);
  Object.defineProperty(created, 'animate', {
    value: (keyframes: Keyframe[]) => {
      const glide = { element: created, keyframes };
      running.add(glide);
      return { cancel: () => running.delete(glide) };
    },
  });
  return created;
};
const composerBox = ({ height, belowIcons }: BoxSize): HTMLElement => {
  const below = belowIcons ?? 0;
  const icons = element(below, ICONS_HEIGHT);
  if (belowIcons !== null) icons.className = 'composer-mobile-actions';
  return element(0, height, 'data-composer-box', [
    element(below + ICONS_HEIGHT, height - below - ICONS_HEIGHT, 'data-composer-morph-prompt'),
    element(below, ICONS_HEIGHT, undefined, [icons]),
    element(0, below),
  ]);
};

const show = (size: BoxSize) => host.replaceChildren(composerBox(size));
const rows = () => [...host.querySelectorAll<HTMLElement>('[data-composer-box] > *')];
const offsets = () => rows().map((row) => row.style.translate);
const iconsBottom = () => host.querySelector('.composer-mobile-actions')?.getBoundingClientRect().bottom ?? Number.NaN;
const promptTop = () => host.querySelector('[data-composer-morph-prompt]')?.getBoundingClientRect().top ?? Number.NaN;
const keyboardMoves = (phase: 'show' | 'hide') => window.dispatchEvent(new CustomEvent('oc:keyboard-anim', { detail: { phase } }));
const keyboardSettlesOpen = () => window.dispatchEvent(new CustomEvent('oc:keyboard-settled', { detail: { open: true } }));

beforeEach(() => {
  dom = installDom();
  Object.defineProperty(dom.window, 'Capacitor', { configurable: true, value: { isNativePlatform: () => true } });
  jest.useFakeTimers();
  running = new Set();
  progress = 0;
  controller = createComposerMorphController();
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(async () => {
  controller.cancel();
  jest.useRealTimers();
  await dom.restore();
});

describe('when only one of the two boxes shows the model line', () => {
  for (const { direction, from, to, offset, phase } of [
    { direction: 'expand', from: CLOSED, to: OPEN, offset: 36, phase: 'show' },
    { direction: 'collapse', from: OPEN, to: CLOSED, offset: -36, phase: 'hide' },
  ] as const) {
    test(`${direction} starts every row ${offset}px off, so the icons and the text stay put, and glides it to its place`, () => {
      show(from);
      const before = { icons: iconsBottom(), prompt: promptTop() };
      controller.run(direction, host, () => show(to));
      expect(offsets()).toEqual(rows().map(() => `0 ${offset}px`));
      expect({ icons: iconsBottom(), prompt: promptTop() }).toEqual(before);

      keyboardMoves(phase);
      expect({ icons: iconsBottom(), prompt: promptTop() }).toEqual(before);
      progress = 1;
      expect(iconsBottom()).toBeCloseTo(BOX_BOTTOM - to.belowIcons);
      expect(promptTop()).toBeCloseTo(BOX_BOTTOM - to.height);
    });
  }

  for (const { ending, end } of [
    { ending: 'the keyboard settles', end: () => { keyboardMoves('show'); keyboardSettlesOpen(); } },
    { ending: 'its time runs out without a keyboard', end: () => jest.advanceTimersByTime(1_000) },
    { ending: 'it is cancelled before it started', end: () => controller.cancel() },
    { ending: 'it is cancelled on its way', end: () => { keyboardMoves('show'); controller.cancel(); } },
  ]) {
    test(`the rows are back in their place once ${ending}`, () => {
      show(CLOSED);
      controller.run('expand', host, () => show(OPEN));
      end();
      expect(offsets()).toEqual(rows().map(() => ''));
      expect(running.size).toBe(0);
      expect(iconsBottom()).toBe(BOX_BOTTOM - OPEN.belowIcons);
    });
  }

  test('a collapse that interrupts an expand starts from where the icons are at that moment', () => {
    show(CLOSED);
    controller.run('expand', host, () => show(OPEN));
    progress = 0.25;
    keyboardMoves('show');
    const before = iconsBottom();
    expect(before).toBeLessThan(BOX_BOTTOM - CLOSED.belowIcons);
    expect(before).toBeGreaterThan(BOX_BOTTOM - OPEN.belowIcons);
    controller.run('collapse', host, () => show(CLOSED));
    expect(iconsBottom()).toBeCloseTo(before);
  });
});

for (const { name, from, to } of [
  { name: 'both boxes have the same height below the icons', from: { ...CLOSED, height: 84, belowIcons: 44 }, to: OPEN },
  { name: 'a box has no icon row', from: CLOSED, to: { ...OPEN, belowIcons: null } },
]) {
  test(`no row is moved when ${name}`, () => {
    show(from);
    controller.run('expand', host, () => show(to));
    expect(offsets()).toEqual(rows().map(() => ''));
    keyboardMoves('show');
    const [box] = host.children;
    expect([...running].some((glide) => glide.element === box)).toBe(true);
    expect([...running].some((glide) => 'translate' in glide.keyframes[0])).toBe(false);
  });
}
