import path from 'node:path';
import { installWindowBlurLog } from './linux-window-blur-start.mjs';
import { createLoadFailureWarningFilter } from './load-failure-warnings.mjs';

export const initializeMainProcessLog = ({ app, log, isDev }) => {
  log.initialize({ preload: false });
  log.transports.file.maxSize = 5 * 1024 * 1024;
  log.transports.file.level = 'info';
  if (String(process.env.OPENCHAMBER_DESKTOP_USER_DATA_DIR || '').trim()) {
    log.transports.file.resolvePathFn = (variables) => path.join(app.getPath('logs'), variables.fileName);
  }
  log.transports.console.level = isDev ? 'debug' : 'warn';
  Object.assign(console, log.functions);
  installWindowBlurLog(log);

  const printProcessWarning = process.listeners('warning').find((listener) => listener.name === 'onWarning');
  if (printProcessWarning) {
    const shouldReportWarning = createLoadFailureWarningFilter();
    process.off('warning', printProcessWarning);
    process.on('warning', (warning) => {
      if (shouldReportWarning(warning)) printProcessWarning(warning);
      else log.debug(`electron: ${warning.message}`);
    });
  }

  const pid = process.pid;
  process.on('uncaughtExceptionMonitor', (error, origin) => {
    log.error('[electron] uncaught main-process exception', {
      pid, origin, name: error instanceof Error ? error.name : typeof error, rss: process.memoryUsage.rss(),
    });
  });
  process.on('exit', (code) => log.info('[electron] Node process exit', { pid, code }));
  app.on('before-quit', () => log.info('[electron] before-quit', { pid }));
  app.on('quit', (_event, code) => log.info('[electron] app quit', { pid, code }));
  app.on('activate', () => log.info('[electron] app activated', { pid }));
};
