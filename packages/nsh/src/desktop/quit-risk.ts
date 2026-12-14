import { z } from "zod";

const count = z.coerce.number().refine(Number.isFinite).catch(0).default(0);
const statusSchema = z.object({
  tunnel: z.object({ active: z.unknown() }).optional(),
  scheduledTasks: z.object({
    enabledScheduledTasksCount: count,
    runningScheduledTasksCount: count,
    hasEnabledScheduledTasks: z.boolean().catch(false).default(false),
    hasRunningScheduledTasks: z.boolean().catch(false).default(false),
  }),
});

export function quitRiskMessage(raw: string): string | null {
  const { tunnel, scheduledTasks } = statusSchema.parse(JSON.parse(raw));
  const { enabledScheduledTasksCount: enabled, runningScheduledTasksCount: running } = scheduledTasks;
  const reasons: string[] = [];
  if (tunnel?.active) reasons.push("an active tunnel");
  if (running > 0) reasons.push(`${running} running scheduled task${running === 1 ? "" : "s"}`);
  if (enabled > 0) reasons.push(`${enabled} enabled scheduled task${enabled === 1 ? "" : "s"}`);
  if (reasons.length) return `Quitting stops the OpenChamber server, so ${reasons.join(", ")} will stop until you open OpenChamber again.`;
  if (scheduledTasks.hasRunningScheduledTasks || scheduledTasks.hasEnabledScheduledTasks) {
    return "Quitting stops the OpenChamber server, its terminals and SSH connections.";
  }
  return null;
}
