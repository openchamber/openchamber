import {
  createPendingClick,
  extensionHostRoute,
  extensionLinkTarget,
  readTrimmedString,
  workflowRunLinkTarget,
} from './notification-host-routing.mjs';
import { createWorkflowRunClicks } from './notification-workflow-run.mjs';

const createExtensionClicks = ({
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
      emitToWindow(main, 'openchamber:extension-waiting');
    },
    take,
    openInHostWindow: async (args) => {
      const target = extensionHostRoute(args, hostRoutingContext());
      if (!target) {
        log.warn('[electron] open-host-extension: no host for runtime key', { runtimeKey: readTrimmedString(args?.runtimeKey) });
        return { opened: false };
      }
      await openHostWindow(target.host, target.route, { reuseOpenWindow: true });
      return { opened: true };
    },
  };
};

export const createDesktopTargetClicks = (dependencies) => {
  const workflowRun = createWorkflowRunClicks(dependencies);
  const extension = createExtensionClicks(dependencies);
  return {
    workflowRun,
    extension,
    isImmediateLink: (type) => type === 'workflow-run' || type === 'extension',
    dispatchLink: (link) => {
      if (link.type === 'workflow-run') {
        void workflowRun.open(workflowRunLinkTarget(link));
        return true;
      }
      if (link.type === 'extension') {
        void extension.open(extensionLinkTarget(link));
        return true;
      }
      return false;
    },
  };
};
