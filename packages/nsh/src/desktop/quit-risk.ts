import { z } from "zod";

const count = z.coerce.number().refine(Number.isFinite).catch(0).default(0);
const scheduledSchema = z.object({
  enabledScheduledTasksCount: count,
  runningScheduledTasksCount: count,
  hasEnabledScheduledTasks: z.boolean().catch(false).default(false),
  hasRunningScheduledTasks: z.boolean().catch(false).default(false),
});
const tunnelSchema = z.object({ active: z.unknown() });
const statusSchema = z.object({ tunnel: tunnelSchema.optional(), scheduledTasks: scheduledSchema.nullable().catch(null) });
type Scheduled = z.infer<typeof scheduledSchema>;

const ROUTE_TIMEOUT_MS = 2_000;

async function readRoute<T>(url: string, schema: z.ZodType<T>): Promise<T | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(ROUTE_TIMEOUT_MS) });
    return response.ok ? schema.parse(await response.json()) : null;
  } catch (error) {
    console.warn(`[desktop] could not read ${url}:`, error);
    return null;
  }
}

export class QuitRisk {
  private tunnel = false;
  private scheduled = scheduledSchema.parse({});

  async refresh(readStatus: () => Promise<string>, serverUrl: string | null): Promise<void> {
    try {
      const status = statusSchema.parse(JSON.parse(await readStatus()));
      this.applyScheduled(status.scheduledTasks);
      this.tunnel = Boolean(status.tunnel?.active);
      return;
    } catch (error) {
      console.warn("[desktop] could not read quit risk over the control link:", error);
    }
    if (!serverUrl) return;
    const [scheduled, tunnel] = await Promise.all([
      readRoute(`${serverUrl}/api/openchamber/scheduled-tasks/status`, scheduledSchema),
      readRoute(`${serverUrl}/api/openchamber/tunnel/status`, tunnelSchema),
    ]);
    this.applyScheduled(scheduled);
    if (tunnel) this.tunnel = Boolean(tunnel.active);
  }

  message(): string | null {
    const { enabledScheduledTasksCount: enabled, runningScheduledTasksCount: running } = this.scheduled;
    const reasons: string[] = [];
    if (this.tunnel) reasons.push("an active tunnel");
    if (running > 0) reasons.push(`${running} running scheduled task${running === 1 ? "" : "s"}`);
    if (enabled > 0) reasons.push(`${enabled} enabled scheduled task${enabled === 1 ? "" : "s"}`);
    if (reasons.length) return `Quitting stops the OpenChamber server, so ${reasons.join(", ")} will stop until you open OpenChamber again.`;
    if (this.scheduled.hasRunningScheduledTasks || this.scheduled.hasEnabledScheduledTasks) {
      return "Quitting stops the OpenChamber server, its terminals and SSH connections.";
    }
    return null;
  }

  private applyScheduled(scheduled: Scheduled | null): void {
    if (scheduled) this.scheduled = scheduled;
  }
}
