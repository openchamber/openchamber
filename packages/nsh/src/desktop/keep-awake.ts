import { KeepAwake } from "openchamber-native";
import { z } from "zod";

import { readFlag, readText, writeFlag, writeText } from "./settings";

const modeSchema = z.enum(["off", "working", "plugged", "working-or-plugged", "always"]);
export type KeepAwakeMode = z.infer<typeof modeSchema>;
export type KeepAwakeStatus = { supported: boolean; supportsPowerSource: boolean; mode: KeepAwakeMode; active: boolean };
export type WatchWork = (report: (working: boolean | null) => void) => () => void;

const IDLE_RELEASE_MS = 5_000;
const DISCONNECT_GRACE_MS = 30_000;
const TICK_MS = 15_000;

export const keepAwakeArgs = z.object({ mode: modeSchema });
const needsWork = (mode: KeepAwakeMode) => mode === "working" || mode === "working-or-plugged";
const needsPower = (mode: KeepAwakeMode) => mode === "plugged" || mode === "working-or-plugged";

export class KeepAwakeControl {
  private readonly watchWork: WatchWork;
  private mode: KeepAwakeMode = "off";
  private working = false;
  private unwatch: (() => void) | null = null;
  private ticks: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private grace: ReturnType<typeof setTimeout> | null = null;
  private release: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(watchWork: WatchWork) {
    this.watchWork = watchWork;
  }

  async start(): Promise<void> {
    const mode = await this.stored();
    if (!this.disposed && this.available(mode)) this.select(mode);
  }

  async status(): Promise<KeepAwakeStatus> {
    const state = KeepAwake.state();
    return { supported: state.supported, supportsPowerSource: state.supportsPowerSource, mode: await this.stored(), active: state.active };
  }

  async set(mode: KeepAwakeMode): Promise<KeepAwakeStatus> {
    if (!this.available(mode)) throw new Error("Invalid keep-awake mode");
    await writeText("keepAwakeMode", mode);
    await writeFlag("keepAwake", mode === "always");
    if (!this.disposed) this.select(mode);
    return this.status();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.select("off");
  }

  private async stored(): Promise<KeepAwakeMode> {
    const saved = modeSchema.safeParse(await readText("keepAwakeMode"));
    if (saved.success && this.available(saved.data)) return saved.data;
    return (await readFlag("keepAwake")) ? "always" : "off";
  }

  private available(mode: KeepAwakeMode): boolean {
    return !needsPower(mode) || KeepAwake.state().supportsPowerSource;
  }

  private select(mode: KeepAwakeMode): void {
    this.mode = mode;
    if (this.ticks) clearInterval(this.ticks);
    this.lastTick = Date.now();
    this.ticks = needsPower(mode) || needsWork(mode) ? setInterval(() => this.tick(), TICK_MS) : null;
    if (needsWork(mode)) {
      this.unwatch ??= this.watch();
      this.apply();
      return;
    }
    this.unwatch?.();
    this.unwatch = null;
    this.stopHoldingWork();
  }

  private tick(): void {
    const slept = Date.now() - this.lastTick > 2 * TICK_MS;
    this.lastTick = Date.now();
    if (slept && this.unwatch) {
      this.unwatch();
      this.onWork(null);
      this.unwatch = this.watch();
    }
    this.apply();
  }

  private apply(): void {
    const plugged = needsPower(this.mode) && !KeepAwake.onBattery();
    const hold = this.mode === "always" || plugged || this.working;
    if (hold !== KeepAwake.state().active) KeepAwake.set(hold);
  }

  private stopHoldingWork(): void {
    if (this.grace) clearTimeout(this.grace);
    if (this.release) clearTimeout(this.release);
    this.grace = null;
    this.release = null;
    this.working = false;
    this.apply();
  }

  private watch(): () => void {
    let current = true;
    const stop = this.watchWork((working) => {
      if (current) this.onWork(working);
    });
    return () => {
      current = false;
      stop();
    };
  }

  private onWork(working: boolean | null): void {
    if (working === null) {
      if (this.working && !this.release && !this.grace) this.grace = setTimeout(() => this.stopHoldingWork(), DISCONNECT_GRACE_MS);
      return;
    }
    if (this.grace) clearTimeout(this.grace);
    this.grace = null;
    if (!working) {
      if (this.working && !this.release) this.release = setTimeout(() => this.stopHoldingWork(), IDLE_RELEASE_MS);
      return;
    }
    if (this.release) clearTimeout(this.release);
    this.release = null;
    this.working = true;
    this.apply();
  }
}
