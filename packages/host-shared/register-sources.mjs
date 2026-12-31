import { registerHooks } from 'node:module';

const library = new URL('./lib/', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (error.code !== 'ERR_MODULE_NOT_FOUND' || !error.url?.startsWith(library) || !error.url.endsWith('.js')) throw error;
      return nextResolve(error.url.slice(0, -3) + '.ts', context);
    }
  },
});
