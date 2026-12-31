import { createThemeFolderWatch } from '../appearance/theme-watch.js';
import type { createFeatureFolderWatches as Create } from '../../../contracts/lib/server-frame/feature-folder-watches.js';

export const createFeatureFolderWatches: typeof Create = () => {
  let themes: ReturnType<typeof createThemeFolderWatch> | undefined;
  let settings: { stop(): void } | undefined;
  let unsubscribe: (() => void) | undefined;
  function stop() {
    unsubscribe?.();
    unsubscribe = undefined;
    themes?.stop();
    themes = undefined;
    settings?.stop();
    settings = undefined;
  }
  return {
    stop,
    async start(deps, announce) {
      stop();
      const { fsPromises, path, customThemesDir: themesDir, settingsRuntime: runtime } = deps;
      if (themesDir) themes = createThemeFolderWatch({
        fsPromises, path, themesDir, onChange: () => announce('openchamber:themes-changed'),
      });
      unsubscribe = runtime.subscribeSettingsChanges(change => announce('openchamber:settings-changed', change));
      const watch = runtime.watchSettingsFiles({ onChange: async change => { await runtime.reconcileExternalSettings(change); } });
      settings = watch;
      await watch.ready;
    },
  };
};
