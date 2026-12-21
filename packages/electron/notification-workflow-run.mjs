import { readTrimmedString, workflowRunHostRoute } from './notification-host-routing.mjs';

const PENDING_WORKFLOW_RUN_TTL_MS = 60_000;

export const createWorkflowRunClicks = ({
  app, getMainWindow, showWindow, emitToWindow, openMainWindow, openHostWindow, hostRoutingContext, log, now = Date.now,
}) => {
  let pending = null;
  const liveMainWindow = () => {
    const main = getMainWindow();
    return main && !main.isDestroyed() ? main : null;
  };

  return {
    open: async (target) => {
      if (!target) return;
      pending = { target, at: now() };
      const main = liveMainWindow();
      if (!main) {
        await openMainWindow();
        return;
      }
      if (process.platform === 'darwin') app.focus({ steal: true });
      if (main.isMinimized()) main.restore();
      showWindow(main);
      main.focus();
      emitToWindow(main, 'openchamber:workflow-run-waiting');
    },
    take: (browserWindow) => {
      const main = getMainWindow();
      if (!browserWindow || !main || browserWindow.id !== main.id) return null;
      const held = pending;
      pending = null;
      return held && now() - held.at < PENDING_WORKFLOW_RUN_TTL_MS ? held.target : null;
    },
    openInHostWindow: async (args) => {
      const target = workflowRunHostRoute(args, hostRoutingContext());
      if (!target) {
        log.warn('[electron] open-host-workflow-run: no host for runtime key', { runtimeKey: readTrimmedString(args?.runtimeKey) });
        return { opened: false };
      }
      await openHostWindow(target.host, target.route, { reuseOpenWindow: true });
      return { opened: true };
    },
  };
};
