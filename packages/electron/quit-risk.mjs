import { z } from 'zod';

const countSchema = z.coerce.number().refine(Number.isFinite).catch(0).default(0);
const scheduledSchema = z.object({
  enabledScheduledTasksCount: countSchema,
  runningScheduledTasksCount: countSchema,
  hasEnabledScheduledTasks: z.boolean().catch(false).default(false),
  hasRunningScheduledTasks: z.boolean().catch(false).default(false),
});
const tunnelSchema = z.object({ active: z.unknown() });
const quitRiskStatusSchema = z.object({ scheduledTasks: z.unknown(), tunnel: z.object({ active: z.unknown() }).optional() });

const fetchJson = async (url) => {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
};

export const createQuitRisk = ({ getServerHandle, getServerUrl }) => {
  const risk = {
    hasActiveTunnel: false,
    hasRunningScheduledTasks: false,
    hasEnabledScheduledTasks: false,
    runningScheduledTasksCount: 0,
    enabledScheduledTasksCount: 0,
  };

  const applyScheduled = (input) => {
    const parsed = scheduledSchema.safeParse(input);
    if (!parsed.success) return;
    const scheduled = parsed.data;
    risk.enabledScheduledTasksCount = scheduled.enabledScheduledTasksCount;
    risk.runningScheduledTasksCount = scheduled.runningScheduledTasksCount;
    risk.hasEnabledScheduledTasks = scheduled.hasEnabledScheduledTasks || risk.enabledScheduledTasksCount > 0;
    risk.hasRunningScheduledTasks = scheduled.hasRunningScheduledTasks || risk.runningScheduledTasksCount > 0;
  };

  const refreshFromServerRoutes = async () => {
    const base = (getServerUrl() ?? '').trim().replace(/\/$/, '');
    if (!base) return;
    const [scheduled, tunnel] = await Promise.all([
      fetchJson(`${base}/api/openchamber/scheduled-tasks/status`),
      fetchJson(`${base}/api/openchamber/tunnel/status`),
    ]);
    applyScheduled(scheduled);
    const parsedTunnel = tunnelSchema.safeParse(tunnel);
    if (parsedTunnel.success) risk.hasActiveTunnel = Boolean(parsedTunnel.data.active);
  };

  return {
    refresh: async () => {
      const handle = getServerHandle();
      if (handle) {
        try {
          const status = quitRiskStatusSchema.parse(await handle.getQuitRiskStatus());
          applyScheduled(status.scheduledTasks);
          risk.hasActiveTunnel = Boolean(status.tunnel?.active);
          return;
        } catch {
        }
      }
      await refreshFromServerRoutes();
    },
    requiresConfirmation: () => risk.hasActiveTunnel || risk.hasRunningScheduledTasks || risk.hasEnabledScheduledTasks,
    message: () => {
      const reasons = [];
      if (risk.hasActiveTunnel) reasons.push('an active tunnel');
      if (risk.runningScheduledTasksCount > 0) {
        reasons.push(`${risk.runningScheduledTasksCount} running scheduled task${risk.runningScheduledTasksCount === 1 ? '' : 's'}`);
      }
      if (risk.enabledScheduledTasksCount > 0) {
        reasons.push(`${risk.enabledScheduledTasksCount} enabled scheduled task${risk.enabledScheduledTasksCount === 1 ? '' : 's'}`);
      }
      if (reasons.length === 0) return 'Background processes (sidecar, SSH sessions) will be stopped.';
      return `OpenChamber detected ${reasons.join(', ')}. Quitting now will stop sidecar/background processes and may interrupt pending work.`;
    },
  };
};
