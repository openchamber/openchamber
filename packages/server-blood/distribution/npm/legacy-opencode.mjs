import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { platformComponent } from '../../select.mjs';

await import(pathToFileURL(join(platformComponent().root, 'libexec/opencode-server/serve.mjs')).href);
