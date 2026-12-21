import {
  extensionHostRoute,
  extensionLinkTarget,
  readTrimmedString,
  workflowRunLinkTarget,
} from './notification-host-routing.mjs';
import { createWorkflowRunClicks } from './notification-workflow-run.mjs';

const PENDING_EXTENSION_TTL_MS = 60_000;

const createExtensionClicks = ({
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
      emitToWindow(main, 'openchamber:extension-waiting');
    },
    take: (browserWindow) => {
      const main = getMainWindow();
      if (!browserWindow || !main || browserWindow.id !== main.id) return null;
      const held = pending;
      pending = null;
      return held && now() - held.at < PENDING_EXTENSION_TTL_MS ? held.target : null;
    },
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
