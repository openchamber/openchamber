import { createRequire } from 'node:module';
import { join } from 'node:path';
import { platformComponent } from '../select.mjs';

export const platformRequire = (): NodeRequire => createRequire(join(platformComponent().root, 'package.json'));
