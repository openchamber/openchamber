import type { Application } from '../shared/http-contracts.js';
import type { createThemeRuntime } from './theme-runtime.js';
export type ThemeRoutesRuntime = Pick<ReturnType<typeof createThemeRuntime>, 'readCustomThemesFromDisk' | 'readThemeBackgroundImage' | 'readThemeFont' | 'installThemePackage' | 'inspectThemePackage' | 'downloadThemePackage' | 'exportThemePackage' | 'saveImportedTheme' | 'deleteImportedTheme'>;
export declare const registerThemeRoutes: (app: Application, themes: ThemeRoutesRuntime) => void;
