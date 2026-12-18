import { onNextFrame } from '@/lib/timing/onNextFrame';
import { springCss } from '@/lib/motion/springs';

const COEFF = new Float64Array(7);

const computeCoefficients = (omega: number, zeta: number, dt: number): void => {
  COEFF[0] = omega;
  COEFF[1] = zeta;
  COEFF[2] = dt;
  const zw = zeta * omega;
  const exp = Math.exp(-zw * dt);
  const near = Math.abs(zeta - 1) < 1e-7;
  const wd = near ? 0 : omega * Math.sqrt(Math.abs(1 - zeta * zeta));
  const wdt = wd * dt;
  const c = near ? 1 : zeta < 1 ? Math.cos(wdt) : Math.cosh(wdt);
  const s = near ? dt : (zeta < 1 ? Math.sin(wdt) : Math.sinh(wdt)) / wd;
  COEFF[3] = exp * (c + zw * s);
  COEFF[4] = exp * s;
  COEFF[5] = -exp * omega * omega * s;
  COEFF[6] = exp * (c - zw * s);
};

const PANEL_SPRING_BASE_DURATION = 0.23;
const PANEL_SPRING_MIN_DURATION = 0.13;
const PANEL_SPRING_MAX_DURATION = 0.23;
const PANEL_SPRING_REFERENCE_PX = 480;

export const PANEL_FLIGHT_TIMEOUT_MS = 1_500;

export const panelSpringDuration = (travelPx?: number): number => {
  if (!travelPx || !Number.isFinite(travelPx) || travelPx <= 0) {
    return PANEL_SPRING_BASE_DURATION;
  }
  const scaled = PANEL_SPRING_BASE_DURATION * Math.sqrt(travelPx / PANEL_SPRING_REFERENCE_PX);
  return Math.min(PANEL_SPRING_MAX_DURATION, Math.max(PANEL_SPRING_MIN_DURATION, scaled));
};

export const panelOpacity = (closed: number): string => (
  closed <= 0 ? '' : String(Math.min(1, Math.max(0, (1 - closed) / 0.15)))
);

export class PanelSpring {
  value: number;
  target: number;
  velocity = 0;
  omega: number;
  zeta: number;

  constructor(initial: number, duration = PANEL_SPRING_BASE_DURATION, bounce = 0) {
    this.value = initial;
    this.target = initial;
    this.omega = (2 * Math.PI) / duration;
    this.zeta = 1 - bounce;
  }

  configure(duration: number, bounce = 0): void {
    this.omega = (2 * Math.PI) / Math.max(0.05, duration);
    this.zeta = 1 - Math.min(Math.max(bounce, 0), 0.95);
  }

  set(target: number): this {
    this.target = target;
    return this;
  }

  snap(value: number): this {
    this.value = value;
    this.target = value;
    this.velocity = 0;
    return this;
  }

  step(dt: number): number {
    const target = this.target;
    const x0 = this.value - target;
    const v0 = this.velocity;
    if (x0 === 0 && v0 === 0) return target;

    const t = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    if (t === 0) return this.value;

    const w = this.omega;
    const z = this.zeta;
    if (w !== COEFF[0] || z !== COEFF[1] || t !== COEFF[2]) {
      computeCoefficients(w, z, t);
    }

    const d = COEFF[3] * x0 + COEFF[4] * v0;
    const velocity = COEFF[5] * x0 + COEFF[6] * v0;

    if (Math.abs(d) < 0.005 && Math.abs(velocity) < 0.02) {
      this.value = target;
      this.velocity = 0;
      return target;
    }

    this.value = target + d;
    this.velocity = velocity;
    return this.value;
  }

  get resting(): boolean {
    return Math.abs(this.value - this.target) < 0.005 && Math.abs(this.velocity) < 0.02;
  }
}

export type FrameJob = (dt: number) => boolean;

interface FrameEntry {
  job: FrameJob;
  read: (() => void) | undefined;
  active: boolean;
  next: FrameEntry | undefined;
}

export type FrameSchedule = (callback: (time: number) => void) => () => void;

export const createFrameLoop = (schedule: FrameSchedule = onNextFrame) => {
  let head: FrameEntry | undefined;
  let tail: FrameEntry | undefined;
  let cancelPending: (() => void) | undefined;
  let previous = 0;
  let hasPrevious = false;
  let running = false;
  let dirty = false;
  let readers = 0;

  const compact = () => {
    dirty = false;
    readers = 0;
    let node = head;
    let last: FrameEntry | undefined;
    head = undefined;
    while (node) {
      if (node.active) {
        if (node.read) readers += 1;
        if (last) last.next = node;
        head ??= node;
        last = node;
      }
      node = node.next;
    }
    if (last) last.next = undefined;
    tail = last;
  };

  const wake = () => {
    if (cancelPending === undefined && !running && head) {
      cancelPending = schedule(tick);
    }
  };

  const tick = (now: number) => {
    cancelPending = undefined;
    running = true;
    const dt = !hasPrevious ? 1 / 60 : Math.max(0, Math.min(0.1, (now - previous) / 1000));
    previous = now;
    hasPrevious = true;
    const end = tail;

    try {
      if (readers > 0) {
        for (let node = head; node; node = node.next) {
          if (node.active && node.read) {
            try {
              node.read();
            } catch (error) {
              node.active = false;
              dirty = true;
              throw error;
            }
          }
          if (node === end) break;
        }
      }

      for (let node = head; node; node = node.next) {
        if (node.active) {
          try {
            if (!node.job(dt)) {
              node.active = false;
              dirty = true;
            }
          } catch (error) {
            node.active = false;
            dirty = true;
            throw error;
          }
        }
        if (node === end) break;
      }
    } finally {
      running = false;
      if (dirty) compact();
      if (!head) hasPrevious = false;
      wake();
    }
  };

  const add = (job: FrameJob, read?: () => void): (() => void) => {
    const entry: FrameEntry = { job, read, active: true, next: undefined };
    if (read) readers += 1;
    if (tail) tail.next = entry;
    head ??= entry;
    tail = entry;
    wake();

    return () => {
      if (!entry.active) return;
      entry.active = false;
      dirty = true;
      if (running) return;
      compact();
      if (!head) {
        cancelPending?.();
        cancelPending = undefined;
        hasPrevious = false;
      }
    };
  };

  return {
    add,
    addMeasured: (read: () => void, write: FrameJob) => add(write, read),
  };
};

export const panelFrameLoop = createFrameLoop();

export const SIDEBAR_SPACER_SPRING = springCss({ duration: panelSpringDuration(280), bounce: 0 });
