import { BUNDLED_RUNTIME, RUNTIME, generatedChunk } from '../../web/scripts/bundle-server-runtime.mjs';

const RUNTIME_IMPORT = /(["'])\.\/(?:runtime|bundle)\.js\1/g;

export const unbundledServerView = (relative, content) => {
  if (relative === BUNDLED_RUNTIME || relative === `${BUNDLED_RUNTIME}.map` || generatedChunk.test(relative)) return null;
  return relative === 'index.js' ? Buffer.from(content.toString('utf8').replace(RUNTIME_IMPORT, `'./${RUNTIME}'`)) : content;
};
