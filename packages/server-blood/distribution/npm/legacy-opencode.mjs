// `openchamber update` of 2.12.1 and older goes on running after npm replaced the package. Before it starts the
// server again it looks for the bundled OpenCode here, and without it leaves the person with no server.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { platformComponent } from '../../select.mjs';

await import(pathToFileURL(join(platformComponent().root, 'libexec/opencode-server/serve.mjs')).href);
