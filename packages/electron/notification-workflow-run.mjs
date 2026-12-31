import { createPendingClick, readTrimmedString, workflowRunHostRoute } from './notification-host-routing.mjs';

export const createWorkflowRunClicks = ({
  app, getMainWindow, showWindow, emitToWindow, openMainWindow, openHostWindow, hostRoutingContext, log, now = Date.now,
}) => {
  const { hold, take, liveMainWindow } = createPendingClick({ getMainWindow, now });

  return {
    open: async (target) => {
      if (!target) return;
      hold(target);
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
    take,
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
