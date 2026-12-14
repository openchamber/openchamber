export type UpdateIdleState = "idle" | "busy" | "unknown";
export type IdleUpdatePhase = "idle" | "waiting" | "counting" | "installing";
export type IdleUpdateSnapshot = {
  phase: IdleUpdatePhase;
  reason: string | null;
  remainingMs: number;
  version: string | null;
  channel: string | null;
};

type Release = { version: string; channel: string };

export type IdleUpdateOptions = {
  readIdle(): Promise<UpdateIdleState>;
  onChange(snapshot: IdleUpdateSnapshot): void;
  showCountdown(seconds: number | null): void;
  install(): Promise<void>;
  countdownMs?: number;
  pollMs?: number;
};

export class IdleUpdateQueue {
  private readonly options: IdleUpdateOptions;
  private generation = 0;
  private queued: Release | null = null;
  private phase: IdleUpdatePhase = "idle";
  private reason: string | null = null;
  private remainingMs = 0;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private countTimer: ReturnType<typeof setTimeout> | null = null;
  private installing: Promise<void> | null = null;
  private stopped = false;

  constructor(options: IdleUpdateOptions) {
    this.options = options;
  }

  snapshot(): IdleUpdateSnapshot {
    return {
      phase: this.phase,
      reason: this.reason,
      remainingMs: this.remainingMs,
      version: this.queued?.version ?? null,
      channel: this.queued?.channel ?? null,
    };
  }

  async queue(release: Release): Promise<IdleUpdateSnapshot> {
    if (this.stopped || this.phase === "installing") return this.snapshot();
    if (!release.version || !release.channel) throw new Error("No downloaded update");
    if (release.version === this.queued?.version && release.channel === this.queued.channel) return this.snapshot();
    this.transition("waiting", release);
    await this.checkIdle(this.generation);
    return this.snapshot();
  }

  cancel(): IdleUpdateSnapshot {
    if (this.phase !== "installing") this.transition("idle", null);
    return this.snapshot();
  }

  stop(): IdleUpdateSnapshot {
    this.stopped = true;
    return this.cancel();
  }

  private emit(): void {
    this.options.onChange(this.snapshot());
  }

  private clearTimers(): void {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    if (this.countTimer) clearTimeout(this.countTimer);
    this.pollTimer = null;
    this.countTimer = null;
  }

  private transition(next: IdleUpdatePhase, release: Release | null): void {
    this.generation += 1;
    this.clearTimers();
    if (this.phase === "counting") this.options.showCountdown(null);
    this.queued = release;
    this.phase = next;
    this.reason = null;
    this.remainingMs = 0;
    this.emit();
  }

  private scheduleCount(generation: number): void {
    const step = Math.min(1_000, this.remainingMs);
    this.countTimer = setTimeout(() => {
      if (generation !== this.generation) return;
      this.remainingMs -= step;
      if (this.remainingMs <= 0) {
        void this.checkIdle(generation, true);
        return;
      }
      this.options.showCountdown(Math.ceil(this.remainingMs / 1000));
      this.emit();
      this.scheduleCount(generation);
    }, step);
  }

  private async checkIdle(generation: number, final = false): Promise<void> {
    if (generation !== this.generation) return;
    const idle = (await this.options.readIdle().catch(() => "unknown")) === "idle";
    if (generation !== this.generation) return;
    if (!idle) {
      if (this.phase !== "waiting") this.transition("waiting", this.queued);
    } else if (final) {
      await this.beginInstall().catch(() => undefined);
      return;
    } else if (this.phase !== "counting") {
      this.phase = "counting";
      this.remainingMs = this.options.countdownMs ?? 30_000;
      this.options.showCountdown(Math.ceil(this.remainingMs / 1000));
      this.emit();
      this.scheduleCount(generation);
    }
    const current = this.generation;
    this.pollTimer = setTimeout(() => void this.checkIdle(current), this.options.pollMs ?? 2_000);
  }

  beginInstall(): Promise<void> {
    if (this.installing) return this.installing;
    if (this.stopped) return Promise.reject(new Error("OpenChamber is quitting"));
    this.transition("installing", this.queued);
    this.installing = this.options
      .install()
      .catch((error: Error) => {
        this.reason = "install-failed";
        throw error;
      })
      .finally(() => {
        this.phase = "idle";
        this.installing = null;
        this.emit();
      });
    return this.installing;
  }
}
