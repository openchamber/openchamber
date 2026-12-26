// React's own web build for a new base, with the Babel cache that packages/web keeps for its dev server. Without it each base puts the
// whole interface through the React Compiler again. An entry's name is the hash of the source, its path, the options and the tool versions.
import type { Plugin, PluginOption } from 'vite';
import config from '../../../packages/web/vite.config';

const flat = (option: PluginOption): Plugin[] => {
  if (Array.isArray(option)) return option.flatMap(flat);
  return !option || option instanceof Promise ? [] : [option];
};
const cache = flat(config.plugins).find((plugin) => plugin.name === 'openchamber:react-babel-cache');
if (cache) delete cache.apply;
else console.warn('No Babel cache in packages/web, so everything compiles again');

export default config;
