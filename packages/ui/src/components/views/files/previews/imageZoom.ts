export const IMAGE_VIEWPORT_PADDING = 12;

const MIN_ZOOM_SCALE = 0.1;
const MAX_ZOOM_SCALE = 16;
const ZOOM_STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16];
const WHEEL_LINE_PIXELS = 16;
const WHEEL_MAX_DELTA = 30;
const DOUBLE_TAP_MAX_INTERVAL_MS = 300;
const DOUBLE_TAP_MAX_DISTANCE_PX = 24;
const DOUBLE_TAP_NEAR_ACTUAL_RATIO = 0.9;
const DOUBLE_TAP_FALLBACK_SCALE = 2;

type Size = { width: number; height: number };

export type TapPoint = { x: number; y: number; time: number };

export const fitImageScale = (natural: Size, viewport: Size, padding = IMAGE_VIEWPORT_PADDING): number => {
  const width = viewport.width - padding * 2;
  const height = viewport.height - padding * 2;
  if (natural.width <= 0 || natural.height <= 0 || width <= 0 || height <= 0) return 1;
  return Math.min(1, width / natural.width, height / natural.height);
};

export const clampImageScale = (scale: number, fitScale: number, minScaleMode: 'absolute' | 'fit' = 'absolute'): number => {
  const minScale = minScaleMode === 'fit' ? fitScale : Math.min(MIN_ZOOM_SCALE, fitScale);
  return Math.min(MAX_ZOOM_SCALE, Math.max(minScale, scale));
};

export const doubleTapZoomScale = (fitScale: number): number => {
  const target = fitScale < DOUBLE_TAP_NEAR_ACTUAL_RATIO ? 1 : DOUBLE_TAP_FALLBACK_SCALE;
  return clampImageScale(target, fitScale, 'fit');
};

export const isDoubleTap = (previous: TapPoint | null, next: TapPoint): boolean => (
  previous !== null
  && next.time >= previous.time
  && next.time - previous.time <= DOUBLE_TAP_MAX_INTERVAL_MS
  && Math.hypot(next.x - previous.x, next.y - previous.y) <= DOUBLE_TAP_MAX_DISTANCE_PX
);

export const stepImageScale = (scale: number, direction: 1 | -1): number => {
  if (direction === 1) {
    return ZOOM_STEPS.find((step) => step > scale * 1.001) ?? MAX_ZOOM_SCALE;
  }
  return [...ZOOM_STEPS].reverse().find((step) => step < scale * 0.999) ?? MIN_ZOOM_SCALE;
};

export const wheelZoomFactor = (deltaY: number, deltaMode: number): number => {
  const pixels = deltaMode === 1 ? deltaY * WHEEL_LINE_PIXELS : deltaY;
  const capped = Math.max(-WHEEL_MAX_DELTA, Math.min(WHEEL_MAX_DELTA, pixels));
  return Math.exp(-capped / 100);
};
