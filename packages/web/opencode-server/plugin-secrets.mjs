import { createRuntimePluginSecretResolver } from '../server/lib/guests/plugin-secret-vault.js';

const resolver = createRuntimePluginSecretResolver(process.env);

export const resolveOpenChamberPluginOptions = (target, options) => resolver.resolve(target, options);
