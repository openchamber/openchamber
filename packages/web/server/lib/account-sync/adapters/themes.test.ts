import fs from 'node:fs/promises';
import path from 'node:path';

import { createThemeRuntime } from '../../appearance/theme-runtime.js';
import { themeFixture, writeFixtureFile } from '../test-support/library-fixture.js';
import { libraryAdapterTests } from '../test-support/library-tests.js';
import { createThemesAdapter } from './themes.js';

libraryAdapterTests('themes', 'library-theme', (dataDir) => {
  const themesDir = path.join(dataDir, 'themes');
  const themeRuntime = createThemeRuntime({ fsPromises: fs, path, themesDir, maxThemeJsonBytes: 512_000, logger: { warn() {} } });
  const file = path.join(themesDir, 'library-theme.json');
  return {
    adapter: createThemesAdapter({ dataDir, themeRuntime }),
    write: (value) => writeFixtureFile(file, JSON.stringify(themeFixture(value))),
    remove: () => themeRuntime.deleteImportedTheme('library-theme'),
    failRead: () => fs.writeFile(file, '{broken'),
  };
});
