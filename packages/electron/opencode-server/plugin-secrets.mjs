import { createRuntimePluginSecretResolver } from '../../host-shared/lib/guests/plugin-secret-vault.js';

const resolver = createRuntimePluginSecretResolver(process.env);

export const resolveOpenChamberPluginOptions = (target, options) => resolver.resolve(target, options);
